//! Tool-call execution engine (Rust Agent Engine): file read/write/edit with
//! fuzzy anchor matching, batch reads, grep, glob, directory listing and shell
//! execution with streaming output + timeouts. Every call returns a structured
//! result; failures are data, never panics.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub type ProgressSink = Arc<Mutex<std::io::BufWriter<std::io::Stdout>>>;

pub fn emit_progress(sink: &ProgressSink, call_id: &str, kind: &str, text: &str) {
    let msg = json!({"method":"progress","params":{"callId":call_id,"kind":kind,"text":text}});
    if let Ok(mut w) = sink.lock() {
        use std::io::Write;
        let _ = writeln!(w, "{}", msg.to_string());
        let _ = w.flush();
    }
}

fn arg_str<'a>(args: &'a Value, keys: &[&str]) -> Option<String> {
    for k in keys {
        if let Some(v) = args.get(*k) {
            if let Some(s) = v.as_str() {
                if !s.is_empty() {
                    return Some(s.to_string());
                }
            } else if v.is_number() || v.is_boolean() {
                return Some(v.to_string());
            }
        }
    }
    None
}

fn resolve_inside(workspace: &Path, raw: &str) -> Result<PathBuf, String> {
    let p = Path::new(raw);
    let joined = if p.is_absolute() {
        p.to_path_buf()
    } else {
        workspace.join(p)
    };
    // Normalise .. and . without requiring the file to exist.
    let mut out = PathBuf::new();
    for comp in joined.components() {
        use std::path::Component::*;
        match comp {
            CurDir => {}
            ParentDir => {
                out.pop();
            }
            c => out.push(c.as_os_str()),
        }
    }
    let ws_norm = {
        let mut o = PathBuf::new();
        for comp in workspace.components() {
            use std::path::Component::*;
            match comp {
                CurDir => {}
                ParentDir => {
                    o.pop();
                }
                c => o.push(c.as_os_str()),
            }
        }
        o
    };
    if !out.starts_with(&ws_norm) {
        return Err(format!("Refusing path outside workspace: {}", raw));
    }
    // Symlink containment (Finding E-1): canonicalise the workspace and the
    // deepest existing ancestor of the target; a symlinked component that
    // resolves outside the real workspace root is refused, and the returned
    // path is rebuilt from the canonical ancestor so later writes cannot be
    // redirected outside either.
    let ws_real = workspace.canonicalize().unwrap_or_else(|_| ws_norm.clone());
    let mut existing = out.clone();
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    while !existing.exists() {
        match existing.file_name() {
            Some(name) => tail.push(name.to_os_string()),
            None => break,
        }
        if !existing.pop() {
            break;
        }
    }
    if let Ok(real) = existing.canonicalize() {
        if !real.starts_with(&ws_real) {
            return Err(format!(
                "Refusing path outside workspace (symlink escape): {}",
                raw
            ));
        }
        let mut rebuilt = real;
        for part in tail.iter().rev() {
            rebuilt.push(part);
        }
        if !rebuilt.starts_with(&ws_real) {
            return Err(format!("Refusing path outside workspace: {}", raw));
        }
        return Ok(rebuilt);
    }
    Ok(out)
}

#[cfg(test)]
mod jail_tests {
    use super::resolve_inside;
    use std::fs;
    use std::path::PathBuf;

    fn temp_ws(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "monoagent-jail-test-{}-{}",
            tag,
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    #[test]
    fn nested_relative_path_is_allowed() {
        let ws = temp_ws("nested");
        let out = resolve_inside(&ws, "src/deep/file.txt").unwrap();
        assert!(out.starts_with(&ws));
        assert!(out.ends_with("src/deep/file.txt"));
    }

    #[test]
    fn dotdot_escape_is_refused() {
        let ws = temp_ws("dotdot");
        assert!(resolve_inside(&ws, "../escape.txt").is_err());
        assert!(resolve_inside(&ws, "a/../../escape.txt").is_err());
    }

    #[test]
    fn absolute_outside_path_is_refused() {
        let ws = temp_ws("abs");
        let outside = std::env::temp_dir().join("monoagent-jail-outside.txt");
        assert!(resolve_inside(&ws, outside.to_str().unwrap()).is_err());
    }

    #[test]
    fn absolute_inside_path_is_allowed() {
        let ws = temp_ws("absin");
        let inside = ws.join("keep.txt");
        let out = resolve_inside(&ws, inside.to_str().unwrap()).unwrap();
        assert_eq!(out, inside);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_escape_is_refused() {
        let ws = temp_ws("symlink");
        let outside = temp_ws("symlink-target");
        std::os::unix::fs::symlink(&outside, ws.join("link")).unwrap();
        assert!(resolve_inside(&ws, "link/evil.txt").is_err());
        // A symlink that stays inside the workspace remains allowed.
        fs::create_dir_all(ws.join("real")).unwrap();
        std::os::unix::fs::symlink(ws.join("real"), ws.join("inner-link")).unwrap();
        assert!(resolve_inside(&ws, "inner-link/ok.txt").is_ok());
    }
}

fn rel_of(workspace: &Path, abs: &Path) -> String {
    abs.strip_prefix(workspace)
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|_| abs.to_string_lossy().replace('\\', "/"))
}

fn err_result(id: &str, kind: &str, message: &str, started: Instant) -> Value {
    json!({
        "id": id, "ok": false, "kind": kind, "error": message,
        "output": format!("Error ({}): {}", kind, message),
        "durationMs": started.elapsed().as_millis() as u64
    })
}

fn ok_result(id: &str, output: String, files_changed: Vec<String>, started: Instant) -> Value {
    json!({
        "id": id, "ok": true, "output": output, "filesChanged": files_changed,
        "durationMs": started.elapsed().as_millis() as u64
    })
}

/// Validate required arguments per tool (schema gate before execution).
fn schema_error(name: &str, args: &Value) -> Option<String> {
    let need_path = ["read_file", "read", "cat", "write_file", "write_to_file", "create_file", "write", "edit_file", "replace_file_content", "edit", "delete_file", "remove_file"];
    if need_path.contains(&name) && arg_str(args, &["path", "file_path", "filepath", "filename"]).is_none() {
        return Some(format!("Missing \"path\" argument for {}", name));
    }
    match name {
        "write_file" | "write_to_file" | "create_file" | "write" => {
            if arg_str(args, &["content", "contents", "text", "code"]).is_none() {
                return Some(format!("Missing \"content\" argument for {}", name));
            }
        }
        "edit_file" | "replace_file_content" | "edit" => {
            if arg_str(args, &["target", "old_string", "oldString", "oldText", "search"]).is_none() {
                return Some(format!("Missing \"target\" argument for {}", name));
            }
        }
        "bash" | "run_command" | "terminal" => {
            if arg_str(args, &["command", "cmd"]).is_none() {
                return Some(format!("Missing \"command\" argument for {}", name));
            }
        }
        "grep" => {
            if arg_str(args, &["pattern", "query", "search"]).is_none() {
                return Some("Missing \"pattern\" argument for grep".to_string());
            }
        }
        "glob" => {
            if arg_str(args, &["pattern", "glob"]).is_none() {
                return Some("Missing \"pattern\" argument for glob".to_string());
            }
        }
        _ => {}
    }
    None
}

fn normalise_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Edit with exact → line-ending-tolerant → fuzzy (whitespace-normalised)
/// anchor matching. Returns (updated_content, replacements).
fn apply_edit(existing: &str, target: &str, replacement: &str, replace_all: bool) -> Option<(String, usize)> {
    // 1) Exact
    if existing.contains(target) {
        let count = if replace_all { existing.matches(target).count() } else { 1 };
        let updated = if replace_all {
            existing.replace(target, replacement)
        } else {
            existing.replacen(target, replacement, 1)
        };
        return Some((updated, count));
    }
    // 2) Line-ending tolerant: normalise both to \n, edit, keep original style.
    let crlf = existing.contains("\r\n");
    let norm = |s: &str| s.replace("\r\n", "\n");
    let (e_n, t_n, r_n) = (norm(existing), norm(target), norm(replacement));
    if e_n.contains(&t_n) {
        let count = if replace_all { e_n.matches(&t_n).count() } else { 1 };
        let mut updated = if replace_all {
            e_n.replace(&t_n, &r_n)
        } else {
            e_n.replacen(&t_n, &r_n, 1)
        };
        if crlf {
            updated = updated.replace('\n', "\r\n");
        }
        return Some((updated, count));
    }
    // 3) Fuzzy: find a window of lines whose whitespace-normalised text matches
    // the target's first line; then match the whole normalised block.
    let target_lines: Vec<&str> = t_n.lines().collect();
    if target_lines.is_empty() {
        return None;
    }
    let existing_lines: Vec<&str> = e_n.lines().collect();
    let target_norm = normalise_ws(&t_n);
    let span = target_lines.len();
    if span <= existing_lines.len() {
        for start in 0..=(existing_lines.len() - span) {
            let window = existing_lines[start..start + span].join("\n");
            if normalise_ws(&window) == target_norm {
                let mut new_lines: Vec<String> = Vec::new();
                new_lines.extend(existing_lines[..start].iter().map(|s| s.to_string()));
                new_lines.push(r_n.clone());
                new_lines.extend(existing_lines[start + span..].iter().map(|s| s.to_string()));
                let mut updated = new_lines.join("\n");
                if e_n.ends_with('\n') && !updated.ends_with('\n') {
                    updated.push('\n');
                }
                if crlf {
                    updated = updated.replace('\n', "\r\n");
                }
                return Some((updated, 1));
            }
        }
    }
    None
}

fn glob_match(pattern: &str, path: &str) -> bool {
    fn inner(pat: &[&str], path: &[&str]) -> bool {
        if pat.is_empty() {
            return path.is_empty();
        }
        if pat[0] == "**" {
            for skip in 0..=path.len() {
                if inner(&pat[1..], &path[skip..]) {
                    return true;
                }
            }
            return false;
        }
        if path.is_empty() {
            return false;
        }
        if !seg_match(pat[0], path[0]) {
            return false;
        }
        inner(&pat[1..], &path[1..])
    }
    fn seg_match(pat: &str, s: &str) -> bool {
        // Greedy wildcard match with star backtracking (no allocations).
        let p: Vec<char> = pat.chars().collect();
        let t: Vec<char> = s.chars().collect();
        let (mut pi, mut ti) = (0usize, 0usize);
        let (mut star_p, mut star_t) = (usize::MAX, 0usize);
        while ti < t.len() {
            if pi < p.len() && (p[pi] == '?' || p[pi] == t[ti]) {
                pi += 1;
                ti += 1;
            } else if pi < p.len() && p[pi] == '*' {
                star_p = pi;
                star_t = ti;
                pi += 1;
            } else if star_p != usize::MAX {
                pi = star_p + 1;
                star_t += 1;
                ti = star_t;
            } else {
                return false;
            }
        }
        while pi < p.len() && p[pi] == '*' {
            pi += 1;
        }
        pi == p.len()
    }
    let pat_owned = pattern.replace('\\', "/");
    let path_owned = path.replace('\\', "/");
    let pat_segs: Vec<&str> = pat_owned.split('/').collect();
    let path_segs: Vec<&str> = path_owned.split('/').collect();
    inner(&pat_segs, &path_segs)
}

const SKIP_DIRS: [&str; 6] = ["node_modules", ".git", "dist", "release", ".monoagent", "target"];

pub type WalkCache = std::sync::Mutex<std::collections::HashMap<String, Arc<Vec<PathBuf>>>>;

fn walk_files(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for entry in jwalk::WalkDir::new(root)
        .skip_hidden(false)
        .parallelism(jwalk::Parallelism::RayonDefaultPool { busy_timeout: Duration::from_secs(1) })
        .into_iter()
        .flatten()
    {
        let p = entry.path();
        if SKIP_DIRS.iter().any(|d| p.components().any(|c| c.as_os_str() == *d)) {
            continue;
        }
        if entry.file_type().is_file() {
            out.push(p);
        }
    }
    out
}

fn walk_files_cached(root: &Path, cache: &WalkCache) -> Arc<Vec<PathBuf>> {
    let key = root.to_string_lossy().to_string();
    if let Ok(guard) = cache.lock() {
        if let Some(v) = guard.get(&key) {
            return Arc::clone(v);
        }
    }
    let files = Arc::new(walk_files(root));
    if let Ok(mut guard) = cache.lock() {
        guard.insert(key, Arc::clone(&files));
    }
    files
}

fn run_shell(
    id: &str,
    workspace: &Path,
    command: &str,
    timeout_ms: u64,
    sink: &ProgressSink,
) -> Value {
    let started = Instant::now();
    #[cfg(windows)]
    let mut cmd = {
        let mut c = Command::new("cmd");
        c.args(["/C", command]);
        c
    };
    #[cfg(not(windows))]
    let mut cmd = {
        let mut c = Command::new("sh");
        c.args(["-c", command]);
        c
    };
    cmd.current_dir(workspace).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = match cmd.spawn() {
        Ok(ch) => ch,
        Err(e) => return err_result(id, "spawn", &format!("Failed to start shell: {}", e), started),
    };
    let (tx, rx) = mpsc::channel::<String>();
    let mut handles = Vec::new();
    if let Some(out) = child.stdout.take() {
        let tx2 = tx.clone();
        handles.push(std::thread::spawn(move || {
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                let _ = tx2.send(line);
            }
        }));
    }
    if let Some(err) = child.stderr.take() {
        let tx2 = tx.clone();
        handles.push(std::thread::spawn(move || {
            for line in BufReader::new(err).lines().map_while(Result::ok) {
                let _ = tx2.send(line);
            }
        }));
    }
    drop(tx);
    let mut collected: Vec<String> = Vec::new();
    let deadline = Duration::from_millis(timeout_ms.max(1000));
    let mut timed_out = false;
    loop {
        match rx.recv_timeout(Duration::from_millis(60)) {
            Ok(line) => {
                emit_progress(sink, id, "stdout", &line);
                if collected.len() < 4000 {
                    collected.push(line);
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
        match child.try_wait() {
            Ok(Some(_)) => {
                // Drain remaining output briefly.
                while let Ok(line) = rx.recv_timeout(Duration::from_millis(30)) {
                    if collected.len() < 4000 {
                        collected.push(line);
                    }
                }
                break;
            }
            Ok(None) => {
                if started.elapsed() > deadline {
                    timed_out = true;
                    let _ = child.kill();
                    let _ = child.wait();
                    break;
                }
            }
            Err(_) => break,
        }
    }
    let status = child.wait().ok();
    let success = !timed_out && status.map(|s| s.success()).unwrap_or(false);
    let mut output = collected.join("\n");
    if output.len() > 48000 {
        output.truncate(48000);
    }
    if timed_out {
        return json!({
            "id": id, "ok": false, "kind": "timeout",
            "error": format!("Command timed out after {} ms and was killed", timeout_ms),
            "output": output, "durationMs": started.elapsed().as_millis() as u64
        });
    }
    json!({
        "id": id, "ok": success,
        "output": if success { output } else { format!("Command failed (exit {:?})\n{}", status.and_then(|s| s.code()), output) },
        "filesChanged": [], "durationMs": started.elapsed().as_millis() as u64
    })
}

pub fn execute_one(workspace: &Path, call: &Value, sink: &ProgressSink) -> Value {
    let cache: WalkCache = std::sync::Mutex::new(std::collections::HashMap::new());
    execute_one_cached(workspace, call, sink, &cache)
}

fn execute_one_cached(workspace: &Path, call: &Value, sink: &ProgressSink, walk_cache: &WalkCache) -> Value {
    let started = Instant::now();
    let id = call.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let name = call.get("name").and_then(|v| v.as_str()).unwrap_or("");
    let args = call.get("args").cloned().unwrap_or_else(|| json!({}));
    if let Some(msg) = schema_error(name, &args) {
        return err_result(&id, "schema", &msg, started);
    }
    let timeout_ms = call.get("timeoutMs").and_then(|v| v.as_u64()).unwrap_or(120_000);
    match name {
        "read_file" | "read" | "cat" => {
            let raw = arg_str(&args, &["path", "file_path", "filepath", "filename"]).unwrap();
            let abs = match resolve_inside(workspace, &raw) {
                Ok(p) => p,
                Err(e) => return err_result(&id, "path", &e, started),
            };
            match std::fs::read_to_string(&abs) {
                Ok(content) => {
                    let lines: Vec<&str> = content.lines().collect();
                    let start = args.get("start_line").and_then(|v| v.as_u64()).unwrap_or(1).max(1) as usize;
                    let end = args
                        .get("end_line")
                        .and_then(|v| v.as_u64())
                        .map(|e| (e as usize).min(lines.len()))
                        .unwrap_or(lines.len());
                    let sliced: String = lines[start.saturating_sub(1)..end.min(lines.len())].join("\n");
                    let sliced = if sliced.len() > 48000 { sliced[..48000].to_string() } else { sliced };
                    ok_result(
                        &id,
                        format!("[File: {} | Lines {}-{} of {}]\n{}", rel_of(workspace, &abs), start, end, lines.len(), sliced),
                        vec![],
                        started,
                    )
                }
                Err(e) => err_result(&id, "io", &format!("read_file {}: {}", raw, e), started),
            }
        }
        "write_file" | "write_to_file" | "create_file" | "write" => {
            let raw = arg_str(&args, &["path", "file_path", "filepath", "filename"]).unwrap();
            let abs = match resolve_inside(workspace, &raw) {
                Ok(p) => p,
                Err(e) => return err_result(&id, "path", &e, started),
            };
            let content = arg_str(&args, &["content", "contents", "text", "code"]).unwrap_or_default();
            if let Some(parent) = abs.parent() {
                if let Err(e) = std::fs::create_dir_all(parent) {
                    return err_result(&id, "io", &format!("mkdir: {}", e), started);
                }
            }
            match std::fs::write(&abs, &content) {
                Ok(_) => {
                    let lines = if content.is_empty() { 0 } else { content.lines().count() };
                    ok_result(
                        &id,
                        format!("Wrote {} bytes ({} lines) to {}", content.len(), lines, rel_of(workspace, &abs)),
                        vec![abs.to_string_lossy().to_string()],
                        started,
                    )
                }
                Err(e) => err_result(&id, "io", &format!("write_file {}: {}", raw, e), started),
            }
        }
        "edit_file" | "replace_file_content" | "edit" => {
            let raw = arg_str(&args, &["path", "file_path", "filepath", "filename"]).unwrap();
            let abs = match resolve_inside(workspace, &raw) {
                Ok(p) => p,
                Err(e) => return err_result(&id, "path", &e, started),
            };
            let existing = match std::fs::read_to_string(&abs) {
                Ok(c) => c,
                Err(e) => return err_result(&id, "io", &format!("File not found: {} ({})", raw, e), started),
            };
            let target = arg_str(&args, &["target", "old_string", "oldString", "oldText", "search"]).unwrap();
            let replacement = arg_str(&args, &["replacement", "new_string", "newString", "newText", "replace"]).unwrap_or_default();
            let replace_all = args.get("replace_all").or_else(|| args.get("replaceAll")).and_then(|v| v.as_bool()).unwrap_or(false);
            match apply_edit(&existing, &target, &replacement, replace_all) {
                Some((updated, count)) => match std::fs::write(&abs, &updated) {
                    Ok(_) => ok_result(
                        &id,
                        format!("Edited {} ({} replacement{})", rel_of(workspace, &abs), count, if count == 1 { "" } else { "s" }),
                        vec![abs.to_string_lossy().to_string()],
                        started,
                    ),
                    Err(e) => err_result(&id, "io", &format!("write after edit: {}", e), started),
                },
                None => err_result(
                    &id,
                    "anchor",
                    &format!("Target string not found in {}. Preview: \"{}\". Call read_file first to verify exact text.", raw, target.chars().take(70).collect::<String>()),
                    started,
                ),
            }
        }
        "delete_file" | "remove_file" => {
            let raw = arg_str(&args, &["path", "file_path", "filepath", "filename"]).unwrap();
            let abs = match resolve_inside(workspace, &raw) {
                Ok(p) => p,
                Err(e) => return err_result(&id, "path", &e, started),
            };
            if !abs.exists() {
                return ok_result(&id, format!("File already absent: {}", raw), vec![], started);
            }
            match std::fs::remove_file(&abs) {
                Ok(_) => ok_result(&id, format!("Deleted {}", rel_of(workspace, &abs)), vec![], started),
                Err(e) => err_result(&id, "io", &format!("delete_file: {}", e), started),
            }
        }
        "list_directory" | "list" => {
            let raw = arg_str(&args, &["path", "dir", "directory"]).unwrap_or_else(|| ".".to_string());
            let abs = match resolve_inside(workspace, &raw) {
                Ok(p) => p,
                Err(e) => return err_result(&id, "path", &e, started),
            };
            match std::fs::read_dir(&abs) {
                Ok(rd) => {
                    let mut names: Vec<String> = rd
                        .flatten()
                        .map(|e| {
                            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
                            format!("{}{}", e.file_name().to_string_lossy(), if is_dir { "/" } else { "" })
                        })
                        .collect();
                    names.sort();
                    ok_result(&id, format!("[Directory: {}]\n{}", rel_of(workspace, &abs), names.join("\n")), vec![], started)
                }
                Err(e) => err_result(&id, "io", &format!("list_directory {}: {}", raw, e), started),
            }
        }
        "glob" => {
            let pattern = arg_str(&args, &["pattern", "glob"]).unwrap();
            let base_raw = arg_str(&args, &["path", "dir"]).unwrap_or_else(|| ".".to_string());
            let base = match resolve_inside(workspace, &base_raw) {
                Ok(p) => p,
                Err(e) => return err_result(&id, "path", &e, started),
            };
            use rayon::prelude::*;
            let all = walk_files_cached(&base, walk_cache);
            let mut hits: Vec<String> = all
                .par_iter()
                .map(|p| rel_of(workspace, p))
                .filter(|r| glob_match(&pattern, r) || glob_match(&pattern, &r.rsplit('/').next().unwrap_or("").to_string()))
                .collect();
            hits.sort();
            hits.truncate(500);
            ok_result(&id, format!("{} file(s) match {}\n{}", hits.len(), pattern, hits.join("\n")), vec![], started)
        }
        "grep" => {
            let pattern = arg_str(&args, &["pattern", "query", "search"]).unwrap();
            let re = match regex::Regex::new(&pattern) {
                Ok(r) => r,
                Err(_) => match regex::Regex::new(&regex::escape(&pattern)) {
                    Ok(r) => r,
                    Err(e) => return err_result(&id, "regex", &format!("Invalid pattern: {}", e), started),
                },
            };
            let base_raw = arg_str(&args, &["path", "dir"]).unwrap_or_else(|| ".".to_string());
            let base = match resolve_inside(workspace, &base_raw) {
                Ok(p) => p,
                Err(e) => return err_result(&id, "path", &e, started),
            };
            let files = walk_files_cached(&base, walk_cache);
            // Chunked parallel grep: 256-file groups in parallel (rayon), stop
            // after the group that reaches the TS engine's 80-match cap — dense
            // patterns exit early, sparse patterns still scan in parallel.
            use rayon::prelude::*;
            let mut hits: Vec<String> = Vec::new();
            for chunk in files.chunks(256) {
                if hits.len() >= 80 {
                    break;
                }
                let mut group: Vec<String> = chunk
                    .par_iter()
                    .filter_map(|f| {
                        let content = std::fs::read_to_string(f).ok()?;
                        let mut local: Vec<String> = Vec::new();
                        for (i, line) in content.lines().enumerate() {
                            if re.is_match(line) {
                                local.push(format!("{}:{}: {}", rel_of(workspace, f), i + 1, line.trim().chars().take(200).collect::<String>()));
                                if local.len() >= 10 {
                                    break;
                                }
                            }
                        }
                        if local.is_empty() { None } else { Some(local) }
                    })
                    .flatten()
                    .collect();
                hits.append(&mut group);
            }
            hits.truncate(80);
            ok_result(&id, format!("{} match(es) for /{}/\n{}", hits.len(), pattern, hits.join("\n")), vec![], started)
        }
        "bash" | "run_command" | "terminal" => {
            let command = arg_str(&args, &["command", "cmd"]).unwrap();
            run_shell(&id, workspace, &command, timeout_ms, sink)
        }
        _ => err_result(&id, "unsupported", &format!("Tool not supported by Rust core: {}", name), started),
    }
}

/// Execute a batch of tool calls TRULY IN PARALLEL (rayon), preserving the
/// original call order in the results.
pub fn execute_batch(workspace: &Path, calls: &[Value], sink: &ProgressSink) -> Value {
    use rayon::prelude::*;
    // One shared directory-walk cache for the whole batch: grep/glob calls on
    // the same root reuse a single parallel walk. Pre-warm it BEFORE the
    // parallel dispatch so concurrent greps never race duplicate walks.
    let cache: WalkCache = std::sync::Mutex::new(std::collections::HashMap::new());
    {
        let mut roots: Vec<PathBuf> = Vec::new();
        for c in calls {
            let name = c.get("name").and_then(|v| v.as_str()).unwrap_or("");
            if name == "grep" || name == "glob" {
                let args = c.get("args").cloned().unwrap_or_else(|| json!({}));
                let base_raw = arg_str(&args, &["path", "dir"]).unwrap_or_else(|| ".".to_string());
                if let Ok(base) = resolve_inside(workspace, &base_raw) {
                    if !roots.contains(&base) {
                        roots.push(base);
                    }
                }
            }
        }
        for root in &roots {
            let _ = walk_files_cached(root, &cache);
        }
    }
    let results: Vec<Value> = calls
        .par_iter()
        .map(|c| execute_one_cached(workspace, c, sink, &cache))
        .collect();
    json!({ "results": results })
}

pub fn supported_tools() -> Vec<&'static str> {
    vec![
        "read_file", "read", "cat", "write_file", "write_to_file", "create_file", "write",
        "edit_file", "replace_file_content", "edit", "delete_file", "remove_file",
        "list_directory", "list", "glob", "grep", "bash", "run_command", "terminal",
    ]
}

pub fn arg_map(args: &Value) -> HashMap<String, String> {
    let mut m = HashMap::new();
    if let Some(obj) = args.as_object() {
        for (k, v) in obj {
            if let Some(s) = v.as_str() {
                m.insert(k.clone(), s.to_string());
            }
        }
    }
    m
}

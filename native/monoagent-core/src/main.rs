//! monoagent-core — Rust performance + agent-engine sidecar for MonoAgent.
//! Speaks line-delimited JSON-RPC over stdio with the Electron main process.
//! Every method has a JS fallback on the TS side; this binary only accelerates.

mod tools;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rayon::prelude::*;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use xxhash_rust::xxh64::xxh64;

fn decode_f32_vec(v: &Value) -> Option<Vec<f32>> {
    if let Some(s) = v.as_str() {
        let bytes = B64.decode(s).ok()?;
        if bytes.len() % 4 != 0 {
            return None;
        }
        let mut out = Vec::with_capacity(bytes.len() / 4);
        for c in bytes.chunks_exact(4) {
            out.push(f32::from_le_bytes([c[0], c[1], c[2], c[3]]));
        }
        return Some(out);
    }
    if let Some(arr) = v.as_array() {
        let mut out = Vec::with_capacity(arr.len());
        for x in arr {
            out.push(x.as_f64()? as f32);
        }
        return Some(out);
    }
    None
}

fn vector_topk(params: &Value) -> Result<Value, String> {
    let dim = params.get("dim").and_then(|v| v.as_u64()).ok_or("missing dim")? as usize;
    let k = params.get("k").and_then(|v| v.as_u64()).unwrap_or(10) as usize;
    let query = decode_f32_vec(params.get("query").ok_or("missing query")?).ok_or("bad query encoding")?;
    if query.len() != dim {
        return Err(format!("query dim {} != {}", query.len(), dim));
    }
    // Matrix: either base64 blob (count inferred) or array of vectors.
    let matrix: Vec<f32> = if let Some(s) = params.get("vectorsB64").and_then(|v| v.as_str()) {
        decode_f32_vec(&json!(s)).ok_or("bad vectorsB64")?
    } else if let Some(arr) = params.get("vectors").and_then(|v| v.as_array()) {
        let mut m = Vec::with_capacity(arr.len() * dim);
        for row in arr {
            let r = decode_f32_vec(row).ok_or("bad vector row")?;
            if r.len() != dim {
                return Err("vector row dim mismatch".to_string());
            }
            m.extend_from_slice(&r);
        }
        m
    } else {
        return Err("missing vectors".to_string());
    };
    if matrix.len() % dim != 0 {
        return Err("matrix size not divisible by dim".to_string());
    }
    let count = matrix.len() / dim;
    let qnorm = query.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-9);
    let scores: Vec<f32> = (0..count)
        .into_par_iter()
        .map(|i| {
            let row = &matrix[i * dim..(i + 1) * dim];
            let mut dot = 0f32;
            let mut rn = 0f32;
            for j in 0..dim {
                dot += row[j] * query[j];
                rn += row[j] * row[j];
            }
            dot / (qnorm * rn.sqrt().max(1e-9))
        })
        .collect();
    let mut idx: Vec<usize> = (0..count).collect();
    let take = k.min(count);
    if take > 0 && count > 0 {
        idx.select_nth_unstable_by(take - 1, |&a, &b| {
            scores[b].partial_cmp(&scores[a]).unwrap_or(std::cmp::Ordering::Equal)
        });
        idx.truncate(take);
        idx.sort_by(|&a, &b| scores[b].partial_cmp(&scores[a]).unwrap_or(std::cmp::Ordering::Equal));
    } else {
        idx.clear();
    }
    Ok(json!({
        "indices": idx,
        "scores": idx.iter().map(|&i| scores[i]).collect::<Vec<_>>(),
        "count": count
    }))
}

/// In-memory embedding matrix (loaded once per index build; queries are then
/// a few KB instead of re-shipping the whole matrix per search).
static MATRIX: Mutex<Option<(Vec<f32>, usize, u64)>> = Mutex::new(None);

fn vector_load(params: &Value) -> Result<Value, String> {
    let dim = params.get("dim").and_then(|v| v.as_u64()).ok_or("missing dim")? as usize;
    let version = params.get("version").and_then(|v| v.as_u64()).unwrap_or(0);
    let data = decode_f32_vec(params.get("vectorsB64").ok_or("missing vectorsB64")?).ok_or("bad vectorsB64")?;
    if data.len() % dim != 0 {
        return Err("matrix size not divisible by dim".to_string());
    }
    let count = data.len() / dim;
    let mut guard = MATRIX.lock().map_err(|_| "matrix lock poisoned")?;
    *guard = Some((data, dim, version));
    Ok(json!({ "loaded": true, "count": count, "version": version }))
}

fn vector_topk_cached(params: &Value) -> Result<Value, String> {
    let version = params.get("version").and_then(|v| v.as_u64()).unwrap_or(0);
    let k = params.get("k").and_then(|v| v.as_u64()).unwrap_or(10) as usize;
    let query = decode_f32_vec(params.get("query").ok_or("missing query")?).ok_or("bad query encoding")?;
    let guard = MATRIX.lock().map_err(|_| "matrix lock poisoned")?;
    let (matrix, dim, loaded_version) = guard.as_ref().ok_or("matrix not loaded")?;
    if *loaded_version != version {
        return Err(format!("matrix version mismatch (loaded {}, want {})", loaded_version, version));
    }
    let dim = *dim;
    if query.len() != dim {
        return Err("query dim mismatch".to_string());
    }
    let count = matrix.len() / dim;
    let qnorm = query.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-9);
    let scores: Vec<f32> = (0..count)
        .into_par_iter()
        .map(|i| {
            let row = &matrix[i * dim..(i + 1) * dim];
            let mut dot = 0f32;
            let mut rn = 0f32;
            for j in 0..dim {
                dot += row[j] * query[j];
                rn += row[j] * row[j];
            }
            dot / (qnorm * rn.sqrt().max(1e-9))
        })
        .collect();
    let mut idx: Vec<usize> = (0..count).collect();
    let take = k.min(count);
    if take > 0 && count > 0 {
        idx.select_nth_unstable_by(take - 1, |&a, &b| {
            scores[b].partial_cmp(&scores[a]).unwrap_or(std::cmp::Ordering::Equal)
        });
        idx.truncate(take);
        idx.sort_by(|&a, &b| scores[b].partial_cmp(&scores[a]).unwrap_or(std::cmp::Ordering::Equal));
    } else {
        idx.clear();
    }
    Ok(json!({
        "indices": idx,
        "scores": idx.iter().map(|&i| scores[i]).collect::<Vec<_>>(),
        "count": count
    }))
}

fn scan_dir(params: &Value) -> Result<Value, String> {
    let root = params.get("root").and_then(|v| v.as_str()).ok_or("missing root")?;
    let root_path = PathBuf::from(root);
    if !root_path.is_dir() {
        return Err(format!("not a directory: {}", root));
    }
    const SKIP: [&str; 7] = ["node_modules", ".git", "dist", "release", ".monoagent", "target", ".cache"];
    let mut paths: Vec<PathBuf> = Vec::new();
    for entry in jwalk::WalkDir::new(&root_path).skip_hidden(false).into_iter().flatten() {
        let p = entry.path();
        if SKIP.iter().any(|d| p.components().any(|c| c.as_os_str() == *d)) {
            continue;
        }
        if entry.file_type().is_file() {
            paths.push(p);
        }
    }
    let files: Vec<Value> = paths
        .par_iter()
        .filter_map(|p| {
            let meta = std::fs::metadata(p).ok()?;
            let size = meta.len();
            let mtime_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            // Hash small files (change detection); large files rely on size+mtime.
            let hash = if size <= 2_000_000 {
                std::fs::read(p).map(|b| format!("{:016x}", xxh64(&b, 0))).unwrap_or_default()
            } else {
                String::new()
            };
            let rel = p
                .strip_prefix(&root_path)
                .map(|r| r.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| p.to_string_lossy().replace('\\', "/"));
            Some(json!({"path": rel, "size": size, "mtimeMs": mtime_ms, "hash": hash}))
        })
        .collect();
    Ok(json!({ "files": files, "count": files.len() }))
}

fn diff_hunks(params: &Value) -> Result<Value, String> {
    let old_text = params.get("oldText").and_then(|v| v.as_str()).ok_or("missing oldText")?;
    let new_text = params.get("newText").and_then(|v| v.as_str()).ok_or("missing newText")?;
    let context = params.get("contextLines").and_then(|v| v.as_u64()).unwrap_or(3) as usize;
    let old_lines: Vec<&str> = old_text.split_inclusive('\n').collect();
    let new_lines: Vec<&str> = new_text.split_inclusive('\n').collect();
    let diff = similar::TextDiff::from_lines(old_text, new_text);
    let mut hunks = Vec::new();
    let mut added = 0usize;
    let mut removed = 0usize;
    for group in diff.grouped_ops(context) {
        let mut lines = Vec::new();
        let mut old_start = usize::MAX;
        let mut new_start = usize::MAX;
        let mut old_count = 0usize;
        let mut new_count = 0usize;
        for op in &group {
            use similar::DiffOp::*;
            let (mut oi, mut ni) = match *op {
                Equal { old_index, new_index, .. } => (old_index, new_index),
                Delete { old_index, new_index, .. } => (old_index, new_index),
                Insert { old_index, new_index, .. } => (old_index, new_index),
                Replace { old_index, new_index, .. } => (old_index, new_index),
            };
            old_start = old_start.min(oi);
            new_start = new_start.min(ni);
            match *op {
                Equal { len, .. } => {
                    for _ in 0..len {
                        lines.push(json!({"t":" ", "text": old_lines.get(oi).copied().unwrap_or("").trim_end_matches(['\n','\r'])}));
                        oi += 1;
                        ni += 1;
                        old_count += 1;
                        new_count += 1;
                    }
                }
                Delete { old_len, .. } => {
                    for _ in 0..old_len {
                        lines.push(json!({"t":"-", "text": old_lines.get(oi).copied().unwrap_or("").trim_end_matches(['\n','\r'])}));
                        oi += 1;
                        old_count += 1;
                        removed += 1;
                    }
                }
                Insert { new_len, .. } => {
                    for _ in 0..new_len {
                        lines.push(json!({"t":"+", "text": new_lines.get(ni).copied().unwrap_or("").trim_end_matches(['\n','\r'])}));
                        ni += 1;
                        new_count += 1;
                        added += 1;
                    }
                }
                Replace { old_len, new_len, .. } => {
                    for _ in 0..old_len {
                        lines.push(json!({"t":"-", "text": old_lines.get(oi).copied().unwrap_or("").trim_end_matches(['\n','\r'])}));
                        oi += 1;
                        old_count += 1;
                        removed += 1;
                    }
                    for _ in 0..new_len {
                        lines.push(json!({"t":"+", "text": new_lines.get(ni).copied().unwrap_or("").trim_end_matches(['\n','\r'])}));
                        ni += 1;
                        new_count += 1;
                        added += 1;
                    }
                }
            }
        }
        hunks.push(json!({
            "oldStart": old_start + 1, "oldCount": old_count,
            "newStart": new_start + 1, "newCount": new_count,
            "lines": lines
        }));
    }
    Ok(json!({ "hunks": hunks, "added": added, "removed": removed }))
}

fn pagerank(params: &Value) -> Result<Value, String> {
    let n = params.get("count").and_then(|v| v.as_u64()).ok_or("missing count")? as usize;
    let edges_v = params.get("edges").and_then(|v| v.as_array()).ok_or("missing edges")?;
    let damping = params.get("damping").and_then(|v| v.as_f64()).unwrap_or(0.85);
    let iterations = params.get("iterations").and_then(|v| v.as_u64()).unwrap_or(30) as usize;
    let mut edges: Vec<(usize, usize)> = Vec::with_capacity(edges_v.len());
    let mut out_deg = vec![0usize; n];
    for e in edges_v {
        let a = e.get(0).and_then(|v| v.as_u64()).unwrap_or(0) as usize;
        let b = e.get(1).and_then(|v| v.as_u64()).unwrap_or(0) as usize;
        if a < n && b < n {
            edges.push((a, b));
            out_deg[a] += 1;
        }
    }
    if n == 0 {
        return Ok(json!({ "ranks": [] }));
    }
    let mut ranks = vec![1.0f64 / n as f64; n];
    for _ in 0..iterations {
        // Dangling-node mass redistributed uniformly.
        let dangling: f64 = (0..n).filter(|&i| out_deg[i] == 0).map(|i| ranks[i]).sum();
        let base = (1.0 - damping) / n as f64 + damping * dangling / n as f64;
        let mut next = vec![base; n];
        // Edge contributions (sequential accumulate; graphs here are sparse).
        for &(a, b) in &edges {
            if out_deg[a] > 0 {
                next[b] += damping * ranks[a] / out_deg[a] as f64;
            }
        }
        ranks = next;
    }
    Ok(json!({ "ranks": ranks }))
}

fn repair_json(params: &Value) -> Result<Value, String> {
    let text = params.get("text").and_then(|v| v.as_str()).ok_or("missing text")?;
    let cleaned = text.trim().trim_start_matches("```json").trim_start_matches("```").trim_end_matches("```").trim();
    // Find first balanced {...} or [...] span (string-aware).
    let bytes = cleaned.as_bytes();
    let mut start: Option<usize> = None;
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'{' || b == b'[' {
            start = Some(i);
            break;
        }
    }
    let start = start.ok_or("no JSON object/array found")?;
    let open = bytes[start];
    let close = if open == b'{' { b'}' } else { b']' };
    let mut depth = 0i32;
    let mut in_str = false;
    let mut esc = false;
    let mut end: Option<usize> = None;
    for i in start..bytes.len() {
        let b = bytes[i];
        if in_str {
            if esc {
                esc = false;
            } else if b == b'\\' {
                esc = true;
            } else if b == b'"' {
                in_str = false;
            }
            continue;
        }
        match b {
            b'"' => in_str = true,
            b if b == open => depth += 1,
            b if b == close => {
                depth -= 1;
                if depth == 0 {
                    end = Some(i);
                    break;
                }
            }
            _ => {}
        }
    }
    let end = end.ok_or("unbalanced JSON")?;
    let mut candidate = cleaned[start..=end].to_string();
    if let Ok(v) = serde_json::from_str::<Value>(&candidate) {
        return Ok(json!({ "ok": true, "repaired": false, "value": v }));
    }
    // Repairs: trailing commas, unquoted keys, single-quoted strings.
    let re_trailing = regex::Regex::new(r",(\s*[}\]])").unwrap();
    candidate = re_trailing.replace_all(&candidate, "$1").to_string();
    let re_keys = regex::Regex::new(r#"([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:)"#).unwrap();
    candidate = re_keys.replace_all(&candidate, "$1\"$2\"$3").to_string();
    let re_sq = regex::Regex::new(r"'([^'\\]*)'").unwrap();
    candidate = re_sq.replace_all(&candidate, "\"$1\"").to_string();
    // Quote bare identifier values (but never true/false/null).
    let re_bare = regex::Regex::new(r#"(:\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*[,}\]])"#).unwrap();
    candidate = re_bare
        .replace_all(&candidate, |caps: &regex::Captures| {
            let word = &caps[2];
            if ["true", "false", "null"].contains(&word) {
                caps[0].to_string()
            } else {
                format!("{}\"{}\"{}", &caps[1], word, &caps[3])
            }
        })
        .to_string();
    match serde_json::from_str::<Value>(&candidate) {
        Ok(v) => Ok(json!({ "ok": true, "repaired": true, "value": v })),
        Err(e) => Ok(json!({ "ok": false, "repaired": true, "error": e.to_string(), "candidate": candidate })),
    }
}

fn context_pack(params: &Value) -> Result<Value, String> {
    let task = params.get("task").and_then(|v| v.as_str()).unwrap_or("");
    let budget = params.get("budgetChars").and_then(|v| v.as_u64()).unwrap_or(24000) as usize;
    let sections = params.get("sections").and_then(|v| v.as_array()).ok_or("missing sections")?;
    let mut sorted: Vec<&Value> = sections.iter().collect();
    sorted.sort_by_key(|s| std::cmp::Reverse(s.get("priority").and_then(|v| v.as_i64()).unwrap_or(0)));
    let mut out = format!("# Context pack for task\n{}\n", task);
    let mut dropped = 0usize;
    let mut included = 0usize;
    for s in sorted {
        let title = s.get("title").and_then(|v| v.as_str()).unwrap_or("Section");
        let content = s.get("content").and_then(|v| v.as_str()).unwrap_or("");
        let block = format!("\n## {}\n{}\n", title, content);
        if out.len() + block.len() <= budget {
            out.push_str(&block);
            included += 1;
        } else {
            let remaining = budget.saturating_sub(out.len());
            if remaining > 200 {
                out.push_str(&block[..remaining.min(block.len())]);
                included += 1;
            }
            dropped += content.len().saturating_sub(remaining);
        }
    }
    Ok(json!({ "pack": out, "included": included, "droppedChars": dropped, "chars": out.len() }))
}

fn dispatch(method: &str, params: &Value, sink: &tools::ProgressSink) -> Result<Value, String> {
    match method {
        "ping" => Ok(json!({"pong": true, "engine": "rust", "version": env!("CARGO_PKG_VERSION"), "tools": tools::supported_tools()})),
        "vector_topk" => vector_topk(params),
        "vector_load" => vector_load(params),
        "vector_topk_cached" => vector_topk_cached(params),
        "scan_dir" => scan_dir(params),
        "diff_hunks" => diff_hunks(params),
        "pagerank" => pagerank(params),
        "repair_json" => repair_json(params),
        "context_pack" => context_pack(params),
        "tools_batch" => {
            let workspace = params.get("workspace").and_then(|v| v.as_str()).ok_or("missing workspace")?;
            let calls = params.get("calls").and_then(|v| v.as_array()).ok_or("missing calls")?;
            Ok(tools::execute_batch(Path::new(workspace), calls, sink))
        }
        "tool_exec" => {
            let workspace = params.get("workspace").and_then(|v| v.as_str()).ok_or("missing workspace")?;
            let call = params.get("call").ok_or("missing call")?;
            Ok(tools::execute_one(Path::new(workspace), call, sink))
        }
        _ => Err(format!("unknown method: {}", method)),
    }
}

fn main() {
    let stdout = std::io::stdout();
    let sink: tools::ProgressSink = Arc::new(Mutex::new(BufWriter::new(stdout)));
    let stdin = std::io::stdin();
    let reader = BufReader::new(stdin);
    let inflight = Arc::new((Mutex::new(0usize), std::sync::Condvar::new()));
    for line in reader.lines() {
        let line = match line {
            Ok(l) => l,
            Err(_) => break,
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(e) => {
                write_line(&sink, &json!({"id": null, "error": {"message": format!("parse error: {}", e)}}));
                continue;
            }
        };
        let id = req.get("id").cloned().unwrap_or(Value::Null);
        let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let params = req.get("params").cloned().unwrap_or_else(|| json!({}));
        let sink2 = Arc::clone(&sink);
        let inflight2 = Arc::clone(&inflight);
        {
            let (lock, _) = &*inflight2;
            *lock.lock().unwrap() += 1;
        }
        // Handle each request on its own thread so long shell runs never block
        // other calls; responses are serialised through the sink mutex.
        std::thread::spawn(move || {
            let resp = match dispatch(&method, &params, &sink2) {
                Ok(result) => json!({"id": id, "result": result}),
                Err(message) => json!({"id": id, "error": {"message": message}}),
            };
            write_line(&sink2, &resp);
            let (lock, cvar) = &*inflight2;
            let mut n = lock.lock().unwrap();
            *n -= 1;
            cvar.notify_all();
        });
    }
    // stdin closed: wait for in-flight requests to finish before exiting.
    let (lock, cvar) = &*inflight;
    let mut n = lock.lock().unwrap();
    while *n > 0 {
        n = cvar.wait(n).unwrap();
    }
}

fn write_line(sink: &tools::ProgressSink, v: &Value) {
    if let Ok(mut w) = sink.lock() {
        let _ = writeln!(w, "{}", v.to_string());
        let _ = w.flush();
    }
}

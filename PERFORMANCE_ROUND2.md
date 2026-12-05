# MonoAgent — Performance Round 2: Rust Core + Rust Agent Engine

Date: 2026-12-05 · Ships in: **v1.2.0** · Engine: Rust sidecar `monoagent-core`
(stdio JSON-RPC, bundled via electron-builder `extraResources`; every method
has a JS fallback — the app never breaks if the binary is missing).

## What was built

**Rust sidecar** (`native/monoagent-core/`, ~2.9 MB static binary; deps:
serde_json, rayon, jwalk, similar, regex, xxhash-rust, base64). Line-delimited
JSON-RPC over stdio, one thread per request, in-flight drain on stdin close.
Methods: `ping`, `scan_dir`, `vector_load` / `vector_topk_cached` /
`vector_topk`, `diff_hunks` (Myers via `similar`), `pagerank`, `repair_json`,
`context_pack` (dropped from wiring, see below), `tools_batch` / `tool_exec`
(the Agent Engine).

**Rust Agent Engine** (`src/tools.rs` in the sidecar): the universal tools'
execution layer runs in Rust — read/write/edit (exact → line-ending-tolerant →
fuzzy whitespace-normalised anchor matching), delete, list, glob, grep
(chunked parallel, 80-match cap = TS parity), bash with streaming `progress`
notifications, per-tool schema validation producing structured errors the
model can recover from (never a crashed run), workspace path containment, and
a shared pre-warmed directory-walk cache. Independent calls in one batch run
**truly in parallel** on a thread pool; results are merged back in the
original call order (Claude Code parallel-batch behaviour).

**TS wiring** (`src/main/services/rust-core-service.ts` + call sites):
- `agent-runtime.executeToolBatchParallel`: Rust fast path for eligible runs
  (≥2 calls, or heavy singles grep/glob/bash); mutating calls are batched
  only with mutually distinct target paths; shell stays single-call so the
  snapshot change-detection keeps working. Emits
  `Rust engine: executing N tool call(s) in parallel…` status events.
- `nvidia-agent-service`: malformed tool-call JSON that fails TS repair gets
  an async Rust `repair_json` retry (balanced-span extraction, trailing-comma /
  unquoted-key / single-quote / bare-value repair).
- `semantic-index-service`: Rust top-k once the index has ≥200 chunks; the
  embedding matrix is loaded into the core once per index version
  (`vector_load`), so per-query payloads are KBs, not MBs.
- `repo-map-service`: Rust PageRank for graphs >300 files (via IPC
  REPOMAP_BUILD). `DiffViewer` prefers Rust hunks with the local LCS fallback.

**Harness behaviours (verified present and covering the Rust path, because
outcomes flow through the same `finalize()`):** Plan → Act → Verify
(agent-brain auto-verify + completion gate), bounded error recovery
(auto-fix nudges ≤2, then a clear final report), structured tool errors.

## Benchmarks (fixture: 10,000 files / 79 MB; embeddings 50,000 × 1024
Float32 = 195 MB; scripts `/tmp/gen-fixture.js`, `/tmp/bench-round2.js`)

| Hot path | JS | Rust | Speedup | Decision |
|---|---|---|---|---|
| Full index scan (10k files) | 493–584 ms | 307–351 ms | 1.4–1.66× | **Kept** — runs off the main process; UI stays smooth during indexing |
| Vector top-k, cached matrix (50k×1024) | 169–193 ms | 65–82 ms | 2.05–2.93× | **Kept** (one-time `vector_load` ≈ 7.9 s per index version, amortised over all searches until the next index build) |
| Diff, large file | LCS 6k lines: ~2.3–2.5 s | Myers 20k lines: 56–76 ms | ≫10× (JS is O(n·m), impractical at 20k) | **Kept** |
| Repo-map PageRank (20k nodes / 100k edges) | 233–366 ms | 91–150 ms | 2.3–3.0× | **Kept** |
| Agent batch: 8 mixed tool calls | ~30 ms (on main process) | 21–38 ms (off-process) | ~1× wall | **Kept for smoothness** — zero main-process jank, progress events stream during long calls; sparse grep 243 ms off-process vs 456 ms on-process |
| Agent batch: 5 calls (E2E scenario) | — | 16–25 ms wall end-to-end | — | Verified in the engine E2E (below) |
| Large single edit apply | 9.4–12.2 ms | 6.9–9.2 ms | ~1.4× | Kept (part of the engine) |
| Context-pack assembly | 0.2 ms | 4–7.6 ms | 0.03× | **DROPPED** — RPC overhead dominates a sub-ms task; IPC/preload wiring removed, decision recorded in `main.ts` |

Round 1 natives (kept from v1.1.0): `@vscode/ripgrep` (~62 ms full scan of
this repo), `@parcel/watcher`. Evaluated and **not** adopted: better-sqlite3 +
sqlite-vec and Tree-sitter native parsers (build/packaging risk in the
Windows pipeline vs measured benefit at current scale; the Rust core covers
the same hot paths without node-gyp).

## Agent Engine E2E (mock-driven, `/tmp/e2e-rust-engine.js`)

A full-stack mock task ("signup feature") executed through
`executeToolBatchParallel` against the built app: `todowrite` plan (4 steps)
→ parallel batch of 5 (backend write, frontend write, read, grep, one edit
with a deliberately wrong anchor) → the bad edit returned a **structured
anchor error** (no crash, other 4 calls succeeded, outcomes in original
order) → recovery edit with the correct anchor succeeded → `node --check`
verify pass emitted `verify_result` and set `verifiedAfterLastEdit`.
**17/17 checks PASS.** The existing Phase A E2E suite (32 checks vs the local
mock NVIDIA endpoint + fake MCP server) also passes unchanged on this build.

## Honest ceiling

Model reply speed is NVIDIA network/API time — no local language changes
that. This round accelerates local hot paths only: indexing, semantic search,
diffing, repo-map ranking, and tool execution smoothness/reliability. Output
quality still depends on the NVIDIA models and on prompt/context engineering;
Rust makes execution fast and reliable, it does not change the model itself.

## Windows pipeline

The Actions windows job installs the Rust toolchain, runs
`cargo build --release`, copies `monoagent-core.exe` into `resources/bin/`,
smoke-tests the ping RPC **before and after packaging** (the packaged copy
inside `release/win-unpacked/resources/bin/` must answer `pong`), so a
release whose app cannot find its sidecar fails the build instead of
shipping.

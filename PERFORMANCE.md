# Performance benchmarks

Whimbrel's pure Rust parsing and path helpers are benchmarked with [Criterion](https://bocoup.com/blog/criterion) in `crates/whimbrel-core/benches/parsing.rs`. Numbers are not enforced in CI because they depend on hardware, but run them before and after touching hot paths such as SVN XML parsing, diff/hygiene checks, or path handling.

```bash
make bench
# or a quick run:
cargo bench -p whimbrel-core --bench parsing -- --warm-up-time 1 --measurement-time 2 --sample-size 20
```

## Baseline (macOS arm64, Rust 1.98, `--release`)

| Benchmark | Fixture | Time |
| --- | --- | --- |
| `svn_xml/parse_info_xml` | one `svn info --xml` response | ~5.1 µs |
| `svn_xml/parse_status_xml_200` | 200 modified entries | ~587 µs |
| `svn_xml/parse_log_xml_100` | 100 log entries × 2 paths | ~408 µs |
| `checks/analyze_text_4000` | 4,000-line source file with conflict markers | ~893 µs |
| `svn_paths/join_svn_url` | base URL + non-ASCII path | ~1.5 µs |
| `svn_paths/percent_decode` | percent-encoded UTF-8 path | ~139 ns |
| `svn_paths/escape_svn_target` | path containing `@` | ~175 ns |

## Fuzzing

Parser smoke fuzzing runs in every `cargo test` via `crates/whimbrel-core/tests/parser_fuzz_smoke.rs` (deterministic malformed inputs and byte mutations). For coverage-guided fuzzing with nightly Rust:

```bash
cargo install cargo-fuzz
cargo +nightly fuzz run parse_svn_xml
cargo +nightly fuzz run path_safety
cargo +nightly fuzz run command_line
```

Targets live in `fuzz/fuzz_targets/`; crash artifacts are written to `fuzz/artifacts/` and ignored by git.

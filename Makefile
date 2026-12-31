.PHONY: dev dev-ui build check test test-rust test-ui bench

dev:
	bun run dev:tauri

dev-ui:
	bun run dev

build:
	bun run build:tauri

check:
	bun run typecheck
	cargo clippy --workspace --all-targets -- -A clippy::too_many_arguments -D warnings

test: test-rust test-ui

test-rust:
	cargo test --workspace

test-ui:
	bun run test

bench:
	cargo bench -p whimbrel-core

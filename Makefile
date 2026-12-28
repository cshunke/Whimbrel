.PHONY: dev dev-ui build check test test-rust test-ui

dev:
	bun run dev:tauri

dev-ui:
	bun run dev

build:
	bun run build:tauri

check:
	bun run typecheck
	cargo check --workspace

test: test-rust test-ui

test-rust:
	cargo test --workspace

test-ui:
	bun run test

## Summary

<!-- What user-visible behavior or bug does this change? -->

## Testing

- [ ] `make check`
- [ ] `make test`
- [ ] `make test-e2e` (if UI behavior changed)
- [ ] `cargo audit` / `bun audit` (if dependencies changed)

## Checklist

- [ ] Added or updated tests for the changed behavior
- [ ] Updated both `en-US` and `zh-CN` i18n strings (if visible copy changed)
- [ ] Updated the curated Guide index / `data-guide-*` annotations (if a view, control, Operation, error, or empty state changed)
- [ ] Updated `README.md` / `README.zh-CN.md` and `CHANGELOG.md` when needed
- [ ] Destructive actions use the confirmation dialog with `danger: true`
- [ ] Did not commit credentials, signing keys, or generated signing overlays

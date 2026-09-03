# Assets And Fixtures

## Purpose

This module supports manual verification and Chrome Web Store presentation. It should not affect runtime behavior except for extension icons and sample data.

## Key Files

- `fixtures/sample.json`
- `fixtures/large-sample-generator.mjs`
- `assets/icon-*.png`
- `store-assets/*`
- `store-assets/source/*`
- `scripts/generate-store-assets.mjs`

## Fixtures

`fixtures/sample.json` is the small manual smoke-test fixture. It should include nested stringified JSON so `Parse as JSON` can be verified quickly.

`fixtures/large-sample-generator.mjs` creates stress payloads for large-file and virtual-scroll checks:

```bash
node fixtures/large-sample-generator.mjs 50000
```

## Store Assets

`scripts/generate-store-assets.mjs` regenerates promotional images from source HTML and normalizes
captured product screenshots under `store-assets/source/` to the Chrome Web Store's 1280×800 format.
It also regenerates the aligned English and Simplified Chinese listing drafts in
`store-assets/listing.md` and `store-assets/listing.zh-CN.md`.

The current store presentation centers on three product capabilities:

- Parse nested strings with **Parse as JSON**.
- Focus on a path with **Isolated views**.
- Reopen local inputs and files from **History**.

```bash
npm run store-assets
```

When browser automation must use a connected browser instead of `playwright-cli`, run
`npm run store-assets -- --sources-only` to regenerate listing and HTML sources without
launching a browser. Capture the promo HTML at its named dimensions and the product
screenshots at 1280×800, saving both the source captures and their corresponding outputs.

## Contracts

- Keep runtime icons under `assets/`.
- Keep store-listing assets under `store-assets/`.
- Do not make runtime code depend on `store-assets/`.
- Keep generated assets reproducible from the script and source HTML where possible.

## Verification

- Run `npm test` for fixture validity checks.
- Run `npm run store-assets` when changing store asset sources.

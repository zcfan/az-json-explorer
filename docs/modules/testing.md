# Testing

## Purpose

Tests protect the extension's module boundaries: pure core logic in Node, worker protocol in Node workers, and project-file invariants through static checks.

## Command

```bash
npm test
```

The project uses Node's built-in test runner. There is no test build step.

## Test Map

| Test File | Protects |
| --- | --- |
| `test/pageJsonDetection.test.mjs` | Conservative raw JSON page takeover rules. |
| `test/path.test.mjs` | Display and copy-path formatting, including parse-aware `JSON.parse(...)` wrapping. |
| `test/clipboard.test.mjs` | Value, JavaScript string literal, and JSON string literal clipboard formatting. |
| `test/parseCache.test.mjs` | Parsed string cache, raw/parsed toggling, error preservation. |
| `test/treeModel.test.mjs` | Child paths, node kinds, visible row flattening, row caps. |
| `test/treeStats.test.mjs` | Bounded fully-expanded node counting for automatic expansion. |
| `test/textSearch.test.mjs` | Chunked long-string search and truncation. |
| `test/treeSearch.test.mjs` | Tree-wide key and primitive value search. |
| `test/searchHighlight.test.mjs` | UI search highlight segmentation and row flags. |
| `test/stringSearchHighlight.test.mjs` | Mapping full-string match offsets onto a bounded text page and its current match. |
| `test/sourcePreview.test.mjs` | HTML detection, indentation, verbatim content, limits, plain-text fallback and syntax/search overlap. |
| `test/feedbackInvitation.test.mjs` | Five-second timeout, explicit profile-wide dismissal, independent version and performance flags, and unavailable storage. |
| `test/expansionState.test.mjs` | Explicit/all/recursive expansion transitions, collapsed exceptions, parsed-node reopening, and search reveal. |
| `test/jsonWorker.test.mjs` | Worker parse, retained root, nested parse, copy text, visible rows, search messages, and history create/list/open/session restore. |
| `test/viewTabs.test.mjs` | Permanent-root, isolation eligibility, raw/parsed modes, duplicate titles, close selection, and lightweight history-session snapshots. |
| `test/manualInputResize.test.mjs` | Manual-input drag threshold, vertical height calculation, minimum height, and click-versus-drag behavior. |
| `test/historyPanelResize.test.mjs` | History-panel drag direction and width/viewer-space bounds. |
| `test/viewerUiState.test.mjs` | Persistent standalone UI-state defaults, validation, bounds, storage failures, and round trips. |
| `test/i18n.test.mjs` | English/Simplified Chinese catalog parity, source key coverage, fallback behavior, Chrome UI-language propagation, and package inclusion. |
| `test/externalLaunch.test.mjs` | Public launch validation, payload handoff, rate limiting, claim, timeout, and tab failures. |
| `test/pageLaunchBridge.test.mjs` | Webpage discovery, trusted-click gating, and bridge errors. |
| `test/integrationClient.test.mjs` | Shared webpage/extension transports, store-page fallback, and error behavior. |
| `test/projectFiles.test.mjs` | Manifest, entrypoint, layout, syntax, and browser-surface invariants. |

## When To Add Tests

- Add core tests for any path, parse cache, tree, detection, or search behavior.
- Add worker tests when a behavior crosses the UI-worker protocol.
- Add project-file tests for manifest, entrypoint, browser module syntax, or intentional DOM hooks.

## Manual Checks

Use Chrome's unpacked extension flow when a change affects actual browser behavior:

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Load this repository folder.
4. Open a raw JSON URL or click the extension icon to open the standalone viewer.

Check expansion, virtual scrolling, `Parse as JSON`, parsed/raw toggle, search, and every applicable key context-menu action for interaction changes.

Open a string containing HTML from both isolation entry points. Check the original text first, then toggle `Parse as HTML` and `View plain text` beside `Copy all`. Check indentation, search across pages, exact original copies and absence of executed markup or subresource requests. Open the same field twice and verify independent modes. Check that plain text, malformed markup and both modes of JSON containing HTML hide the toggle.

In a temporary Chrome profile, verify that the Issues invitation disappears after five seconds, the version notice after ten, and the file warning stays visible. Reopen to confirm the invitation returns. Verify that only the Issues link is underlined in the invitation, including on hover and keyboard focus. Activate the adjacent dismissal button by mouse and keyboard in separate profiles. Verify there is no navigation, then reopen standalone and embedded viewers on different sites before and after a full restart with the same profile. Only the invitation should stay dismissed.

For localization changes, run the same checks once with Chrome in English and once
with Chrome in Simplified Chinese. Confirm the Manifest name/description, standalone
viewer, embedded viewer, dynamic statuses, dialogs, context menus, and accessibility
labels all follow the browser UI language.

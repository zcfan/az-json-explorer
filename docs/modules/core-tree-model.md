# Core Tree Model

## Purpose

The core tree model turns parsed JSON values into stable path identities and visible row summaries. It is the shared contract between worker state and UI rendering.

## Key Files

- `src/core/path.js`
- `src/core/treeModel.js`
- `src/core/parseCache.js`
- `test/path.test.mjs`
- `test/treeModel.test.mjs`
- `test/parseCache.test.mjs`

## Concepts

Path arrays are canonical node identity:

```js
['payload', 'items', 0, 'id']
```

Use `pathKey(path)` when storing paths in maps or sets. It serializes the array with `JSON.stringify`.

`formatPath(path)` is a display label using `$`, such as `$.payload.items[0].id`.

`formatCopyPath(path, parseCache)` is a JavaScript expression rooted at `root`. It wraps parsed string ancestors with `JSON.parse(...)`, such as:

```js
JSON.parse(root.payload).items[0].extra
```

## Parse Cache Semantics

`ParseCache` tracks string nodes parsed via `Parse as JSON`:

- `originalValue`: the original string.
- `parsedValue`: parsed object or array.
- `displayMode`: `parsed` or `raw`.
- `error`: latest parse error for that path.

Parse failures keep the last successful parsed value but switch display mode to `raw`.

## Visible Rows

`collectVisibleRows(rootValue, options)` walks the tree according to one of two expansion modes. In `explicit` mode, `expandedKeys` lists individually opened containers. In `all` mode, every expandable container opens. `recursiveExpandedKeys` compactly marks subtrees that should open at every depth, while `collapsedKeys` stores manual exceptions in either mode.

It returns rows with:

- `rowType: 'node'` for data nodes, or `rowType: 'close'` for structural closing brackets
- raw `value`
- `effectiveValue`, which may be parsed cache content
- raw and effective kinds
- expansion state
- parse state and parse errors
- `lineNumber` in the fully expanded tree, independent of expansion state
- `subtreeLineCount` on node rows, including their hidden descendants and closing row

The worker converts these internal rows into UI-safe summaries before sending them to the main thread.

Expanded non-empty objects and arrays have an opening bracket on their node row and a
separate closing row after their visible descendants. Closing rows share the container's
canonical path and display depth, but are not additional JSON nodes. They carry only
their row type, path identity, depth, and effective container kind. Empty containers stay
on one line as `{}` / `[]`; folded containers show `{…}` / `[…]` with their item count.
Closing rows count toward the visible-row limit and yield budget. A truncated subtree
does not receive an invented closing row.

Line counting respects the current raw/parsed display mode, including nested parsed
strings, and starts at 1 for an isolated root. Empty containers occupy one line.
Counting yields while traversing hidden content without allocating hidden row summaries.
The optional `lineCountCache` holds container subtree sizes in a WeakMap; callers may
reuse it only for the same immutable JSON tree and parsed display modes. The display
row cap limits returned rows, not their line numbers or the fully expanded total.

## Contracts

- Do not replace path arrays with string paths internally.
- Array indexes stay numeric in path arrays.
- Object child order follows `Object.keys(value)`.
- `all` mode must use collapsed-path exceptions; do not enumerate every expanded container.
- Recursive expansion must store subtree roots, not every descendant path.
- Row collection must yield every `yieldEvery` visits to avoid long blocking work.
- Copy-path formatting must stay parse-aware for nested parsed strings.

## Verification

- Run `npm test -- test/path.test.mjs test/treeModel.test.mjs test/parseCache.test.mjs`.
- Run full `npm test` after changes that affect worker or UI row behavior.

import assert from 'node:assert/strict';
import test from 'node:test';

import { ParseCache } from '../src/core/parseCache.js';
import {
  collectVisibleRows,
  getChildNodes,
  getNodeKind,
  pathKey,
} from '../src/core/treeModel.js';

test('expanded containers have distinct closing rows with the same canonical path', async () => {
  const rows = await collectVisibleRows({ tags: ['one'], empty: {} }, { expansionMode: 'all' });
  assert.deepEqual(rows.map((row) => [row.rowType, row.depth, row.path]), [
    ['node', 0, []],
    ['node', 1, ['tags']],
    ['node', 2, ['tags', 0]],
    ['close', 1, ['tags']],
    ['node', 1, ['empty']],
    ['close', 0, []],
  ]);
});

test('folding removes closing rows and truncation does not invent subtree endings', async () => {
  const value = { tags: ['one', 'two'], empty: [] };
  const folded = await collectVisibleRows(value, {
    expansionMode: 'all', collapsedKeys: new Set([pathKey(['tags'])]),
  });
  assert.deepEqual(folded.filter((row) => row.rowType === 'close').map((row) => row.path), [[]]);
  for (const maxRows of [1, 2, 3, 4, 5]) {
    const truncated = await collectVisibleRows(value, { expansionMode: 'all', maxRows, yieldEvery: 1 });
    assert.equal(truncated.length, maxRows);
    assert.equal(truncated.some((row) => row.rowType === 'close' && row.path.length === 0), false);
    assert.equal(truncated.some((row) => row.rowType === 'close' && row.path[0] === 'tags'), maxRows === 5);
  }
});

test('classifies JSON value kinds', () => {
  assert.equal(getNodeKind(null), 'null');
  assert.equal(getNodeKind([]), 'array');
  assert.equal(getNodeKind({}), 'object');
  assert.equal(getNodeKind('x'), 'string');
  assert.equal(getNodeKind(1), 'number');
  assert.equal(getNodeKind(false), 'boolean');
});

test('folded subtrees reserve all their lines including closing brackets', async () => {
  const value = { first: { list: [1, { deep: true }], empty: [] }, last: { value: 2 } };
  const lineCountCache = new WeakMap();
  const full = await collectVisibleRows(value, { expansionMode: 'all', lineCountCache });
  const identity = (row) => `${row.rowType}:${row.pathKey}`;
  const numbers = new Map(full.map((row) => [identity(row), row.lineNumber]));
  assert.deepEqual(full.map((row) => row.lineNumber), full.map((_, index) => index + 1));
  for (const expansion of [
    { expandedKeys: new Set() },
    { expandedKeys: new Set([pathKey([])]) },
    { expansionMode: 'all', collapsedKeys: new Set([pathKey(['first'])]) },
    { expansionMode: 'all', collapsedKeys: new Set([pathKey(['first', 'list', 1])]) },
    { expandedKeys: new Set([pathKey([])]), recursiveExpandedKeys: new Set([pathKey(['last'])]) },
  ]) {
    const rows = await collectVisibleRows(value, { ...expansion, lineCountCache });
    assert.equal(rows[0].subtreeLineCount, full.length);
    for (const row of rows) assert.equal(row.lineNumber, numbers.get(identity(row)));
  }
  const capped = await collectVisibleRows(value, {
    expandedKeys: new Set([pathKey([])]), maxRows: 3, lineCountCache,
  });
  assert.deepEqual(capped.map((row) => row.lineNumber), [1, 2, 11]);
  assert.equal(capped[0].subtreeLineCount, 14);
});

test('folding reuses cached subtree counts instead of walking hidden descendants', async () => {
  let reads = 0;
  const hidden = { get leaf() { reads += 1; return true; } };
  const value = { hidden, tail: 1 };
  const options = { expandedKeys: new Set([pathKey([])]), lineCountCache: new WeakMap() };
  const first = await collectVisibleRows(value, options);
  assert.equal(reads, 1);
  assert.equal(options.lineCountCache.get(hidden), 3);
  const next = await collectVisibleRows(value, options);
  assert.equal(reads, 1);
  assert.deepEqual(next.map((row) => row.lineNumber), first.map((row) => row.lineNumber));
});

test('hidden lines beyond the display cap still contribute to following line numbers', async () => {
  const value = { hidden: Array.from({ length: 100001 }, (_, index) => index), tail: true };
  const rows = await collectVisibleRows(value, {
    expandedKeys: new Set([pathKey([])]), maxRows: 3,
  });
  assert.deepEqual(rows.map((row) => row.lineNumber), [1, 2, 100005]);
  assert.equal(rows[0].subtreeLineCount, 100006);
});

test('isolated parsed trees reserve hidden parsed descendants without changing paths', async () => {
  const path = ['payload'];
  const source = '{"nested":"{\\"items\\":[1,2]}","tail":true}';
  const cache = new ParseCache();
  const parsed = JSON.parse(source);
  cache.storeParsed(path, source, parsed);
  cache.storeParsed([...path, 'nested'], parsed.nested, JSON.parse(parsed.nested));
  const options = { rootPath: path, parseCache: cache, expandedKeys: new Set([pathKey(path)]) };
  const rows = await collectVisibleRows(source, options);
  assert.deepEqual(rows.map((row) => row.lineNumber), [1, 2, 8, 9]);
  assert.deepEqual(rows[1].path, ['payload', 'nested']);
  assert.equal(cache.getOriginal(path), source);
  cache.setDisplayMode([...path, 'nested'], 'raw');
  const raw = await collectVisibleRows(source, options);
  assert.deepEqual(raw.map((row) => row.lineNumber), [1, 2, 3, 4]);
});

test('returns child nodes with stable paths for objects and arrays', () => {
  const value = { users: [{ name: 'Ada' }], active: true };

  assert.deepEqual(
    getChildNodes(value).map((child) => ({
      key: child.key,
      path: child.path,
      kind: child.kind,
    })),
    [
      { key: 'users', path: ['users'], kind: 'array' },
      { key: 'active', path: ['active'], kind: 'boolean' },
    ],
  );

  assert.deepEqual(getChildNodes(value.users)[0].path, [0]);
});

test('collects only visible rows based on expansion state', async () => {
  const value = { users: [{ name: 'Ada' }, { name: 'Grace' }], meta: { count: 2 } };
  const expandedKeys = new Set([pathKey([]), pathKey(['users'])]);

  const rows = await collectVisibleRows(value, { expandedKeys, yieldEvery: 2 });

  assert.deepEqual(
    rows.filter((row) => row.rowType !== 'close').map((row) => [row.depth, row.key, row.kind, row.expandable, row.expanded]),
    [
      [0, '$', 'object', true, true],
      [1, 'users', 'array', true, true],
      [2, 0, 'object', true, false],
      [2, 1, 'object', true, false],
      [1, 'meta', 'object', true, false],
    ],
  );
});

test('collects an isolated subtree while preserving canonical paths', async () => {
  const value = { users: [{ name: 'Ada' }, { name: 'Grace' }], active: true };
  const isolatedRoot = value.users;
  const rootPath = ['users'];
  const rows = await collectVisibleRows(isolatedRoot, {
    rootPath,
    expandedKeys: new Set([pathKey(rootPath)]),
  });

  assert.deepEqual(
    rows.filter((row) => row.rowType !== 'close').map((row) => [row.depth, row.key, row.path, row.pathKey]),
    [
      [0, '$', ['users'], pathKey(['users'])],
      [1, 0, ['users', 0], pathKey(['users', 0])],
      [1, 1, ['users', 1], pathKey(['users', 1])],
    ],
  );
});

test('uses cached parsed string as expandable children without losing raw string row', async () => {
  const value = { payload: '{"items":[1,2]}' };
  const cache = new ParseCache();
  cache.storeParsed(['payload'], value.payload, { items: [1, 2] });

  const rows = await collectVisibleRows(value, {
    expandedKeys: new Set([pathKey([]), pathKey(['payload'])]),
    parseCache: cache,
  });

  assert.deepEqual(
    rows.filter((row) => row.rowType !== 'close').map((row) => ({
      key: row.key,
      kind: row.kind,
      parsed: row.parsed,
      expandable: row.expandable,
    })),
    [
      { key: '$', kind: 'object', parsed: false, expandable: true },
      { key: 'payload', kind: 'string', parsed: true, expandable: true },
      { key: 'items', kind: 'array', parsed: false, expandable: true },
    ],
  );
});

test('caps visible row collection to protect rendering work', async () => {
  const value = { records: Array.from({ length: 1000 }, (_, index) => ({ id: index })) };
  const rows = await collectVisibleRows(value, {
    expandedKeys: new Set([pathKey([]), pathKey(['records'])]),
    maxRows: 25,
    yieldEvery: 5,
  });

  assert.equal(rows.length, 25);
  assert.equal(rows[0].key, '$');
  assert.equal(rows[1].key, 'records');
});

test('all mode expands every container except collapsed path exceptions', async () => {
  const value = {
    open: { deep: { value: 1 } },
    closed: { hidden: 2 },
  };

  const rows = await collectVisibleRows(value, {
    expansionMode: 'all',
    collapsedKeys: new Set([pathKey(['closed'])]),
  });

  assert.deepEqual(
    rows.filter((row) => row.rowType !== 'close').map((row) => [row.pathKey, row.expanded]),
    [
      [pathKey([]), true],
      [pathKey(['open']), true],
      [pathKey(['open', 'deep']), true],
      [pathKey(['open', 'deep', 'value']), false],
      [pathKey(['closed']), false],
    ],
  );
});

test('all mode expands parsed string containers without parsing raw strings', async () => {
  const value = {
    parsed: '{"items":[1]}',
    raw: '{"hidden":true}',
  };
  const cache = new ParseCache();
  cache.storeParsed(['parsed'], value.parsed, { items: [1] });

  const rows = await collectVisibleRows(value, {
    expansionMode: 'all',
    parseCache: cache,
  });

  assert.deepEqual(
    rows.filter((row) => row.rowType !== 'close').map((row) => [row.pathKey, row.expandable, row.expanded]),
    [
      [pathKey([]), true, true],
      [pathKey(['parsed']), true, true],
      [pathKey(['parsed', 'items']), true, true],
      [pathKey(['parsed', 'items', 0]), false, false],
      [pathKey(['raw']), false, false],
    ],
  );
});

test('recursive roots expand only their subtree in explicit mode', async () => {
  const value = {
    open: { deep: { value: 1 } },
    closed: { hidden: 2 },
  };

  const rows = await collectVisibleRows(value, {
    expandedKeys: new Set([pathKey([])]),
    recursiveExpandedKeys: new Set([pathKey(['open'])]),
  });

  assert.deepEqual(
    rows.filter((row) => row.rowType !== 'close').map((row) => [row.pathKey, row.expanded, row.recursivelyExpanded]),
    [
      [pathKey([]), true, false],
      [pathKey(['open']), true, true],
      [pathKey(['open', 'deep']), true, true],
      [pathKey(['open', 'deep', 'value']), false, true],
      [pathKey(['closed']), false, false],
    ],
  );
});

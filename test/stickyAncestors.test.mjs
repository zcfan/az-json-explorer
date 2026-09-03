import assert from 'node:assert/strict';
import test from 'node:test';
import { ParseCache } from '../src/core/parseCache.js';
import { collectVisibleRows } from '../src/core/treeModel.js';
import {
  createStickyRowModel,
  getStickyAncestorIndexes,
  getStickyExitScrollTop,
  getStickyViewportState,
} from '../src/ui/stickyAncestors.js';

function getStickyViewportAncestorIndexes(rows, ...args) {
  return getStickyViewportState(createStickyRowModel(rows), ...args).ancestors.map(({ rowIndex }) => rowIndex);
}

test('a parent never jumps backwards as it enters sticky context', () => {
  const model = createStickyRowModel([0, 1, 1, 1, 2, 2].map((depth) => ({ depth })));
  let previousTop = Infinity;
  for (let scrollTop = 35; scrollTop <= 40; scrollTop += 0.25) {
    // The node at row 3 meets the root's sticky bottom at scrollTop=36.
    const sticky = getStickyViewportState(model, scrollTop, 18, 10)
      .ancestors.find(({ rowIndex }) => rowIndex === 3);
    const top = sticky?.top ?? 3 * 18 - scrollTop;
    assert.ok(top <= previousTop, `parent jumped from ${previousTop}px to ${top}px at scrollTop=${scrollTop}`);
    assert.equal(top, Math.max(18, 54 - scrollTop));
    previousTop = top;
  }
  for (let scrollTop = 40; scrollTop >= 35; scrollTop -= 0.25) {
    const sticky = getStickyViewportState(model, scrollTop, 18, 10)
      .ancestors.find(({ rowIndex }) => rowIndex === 3);
    assert.equal(sticky?.top ?? 54 - scrollTop, Math.max(18, 54 - scrollTop));
  }
});

test('closing rows keep their owner but never replace it as an ancestor', async () => {
  const rows = await collectVisibleRows({ tags: ['one'], after: true }, { expansionMode: 'all' });
  const { parentIndexes, endIndexes } = createStickyRowModel(rows);
  assert.deepEqual(Array.from(parentIndexes), [-1, 0, 1, 1, 0, 0]);
  assert.equal(endIndexes[1], 3);
  assert.equal(endIndexes[0], 5);
});

test('closing brackets push ancestors out one pixel at a time, from inner to outer', async () => {
  const rows = await collectVisibleRows({
    details: { tags: Array.from({ length: 20 }, (_, i) => i) },
    after: true,
  }, { expansionMode: 'all' });
  const model = createStickyRowModel(rows);
  const stateAt = (scroll) => getStickyViewportState(model, scroll, 18, 10);
  // tags closes at row 23. Its top reaches the bottom of three sticky rows at 360px.
  for (const delta of [0, 0.25, 1, 3, 9, 17, 17.75]) {
    const state = stateAt(360 + delta);
    assert.deepEqual(state.ancestors, [
      { rowIndex: 0, top: 0 },
      { rowIndex: 1, top: 18 },
      { rowIndex: 2, top: 36 - delta },
    ]);
    assert.equal(state.height, 54 - delta);
  }
  assert.deepEqual(stateAt(378).ancestors, [{ rowIndex: 0, top: 0 }, { rowIndex: 1, top: 18 }]);
  assert.deepEqual(stateAt(405).ancestors, [{ rowIndex: 0, top: 0 }, { rowIndex: 1, top: 9 }]);
  assert.deepEqual(stateAt(414).ancestors, [{ rowIndex: 0, top: 0 }]);
  assert.deepEqual(stateAt(459).ancestors, [{ rowIndex: 0, top: -9 }]);
  assert.deepEqual(stateAt(468).ancestors, []);
  // Going backwards uses the same geometry, with no animation or direction-dependent state.
  assert.equal(stateAt(369).height, 45);
});

test('deep trees keep the root-first cap through deeper entries and closing rows', async () => {
  let value = Array.from({ length: 30 }, (_, index) => index);
  for (let depth = 0; depth < 12; depth += 1) value = { nested: value };
  const rows = await collectVisibleRows(value, { expansionMode: 'all' });
  const model = createStickyRowModel(rows);
  for (const limit of [1, 3, 10]) {
    const expected = Array.from({ length: limit }, (_, rowIndex) => ({ rowIndex, top: rowIndex * 18 }));
    const exitStart = model.endIndexes[limit - 1] * 18 - limit * 18;
    const positions = [0.25, 18, 19, 36, 57, 180, 360, exitStart];
    // Deeper entries and their closing rows cannot replace a retained ancestor,
    // in either scroll direction.
    for (const scrollTop of [...positions, ...positions.toReversed()]) {
      const state = getStickyViewportState(model, scrollTop, 18, limit);
      assert.deepEqual(state.ancestors, expected, `limit=${limit}, scrollTop=${scrollTop}`);
      assert.equal(state.height, limit * 18);
    }
    // Only a retained ancestor's own closing row can push it out.
    for (let count = limit; count > 0; count -= 1) {
      const start = model.endIndexes[count - 1] * 18 - count * 18;
      for (const delta of [0, 0.25, 9, 17.75, 18]) {
        const state = getStickyViewportState(model, start + delta, 18, limit);
        const remaining = expected.slice(0, count - 1);
        if (delta < 18) remaining.push({ rowIndex: count - 1, top: (count - 1) * 18 - delta });
        assert.deepEqual(state.ancestors, remaining);
        assert.equal(state.height, count * 18 - delta);
      }
    }
  }
});

test('isolated parsed roots use display depths and closing rows for sticky bounds', async () => {
  const path = ['outside', 'payload'];
  const raw = JSON.stringify({ tags: Array.from({ length: 20 }, (_, i) => i) });
  const cache = new ParseCache();
  cache.storeParsed(path, raw, JSON.parse(raw));
  const rows = await collectVisibleRows(raw, { rootPath: path, parseCache: cache, expansionMode: 'all' });
  const model = createStickyRowModel(rows);
  const state = getStickyViewportState(model, 369, 18, 10);
  assert.deepEqual(state.ancestors, [{ rowIndex: 0, top: 0 }, { rowIndex: 1, top: 9 }]);
  assert.equal(rows[state.ancestors[0].rowIndex].parsed, true);
  assert.deepEqual(rows[0].path, path);
});

test('builds parent indexes from flattened tree depths', () => {
  const rows = [0, 1, 2, 2, 1, 2, 3].map((depth) => ({ depth }));

  assert.deepEqual(Array.from(createStickyRowModel(rows).parentIndexes), [-1, 0, 1, 1, 0, 4, 5]);
});

test('returns the first ten ancestors starting at the root', () => {
  const rows = Array.from({ length: 13 }, (_, depth) => ({ depth }));
  const parentIndexes = createStickyRowModel(rows).parentIndexes;

  assert.deepEqual(getStickyAncestorIndexes(parentIndexes, 12, 10), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('positions a located row immediately below its sticky ancestors', () => {
  const rows = Array.from({ length: 13 }, (_, depth) => ({ depth }));
  const parentIndexes = createStickyRowModel(rows).parentIndexes;

  assert.equal(getStickyExitScrollTop(parentIndexes, 0, 18, 10), 0);
  assert.equal(getStickyExitScrollTop(parentIndexes, 7, 18, 10), 0);
  assert.equal(getStickyExitScrollTop(parentIndexes, 12, 18, 10), 36);
});

test('promotes parent rows covered by the sticky region into the sticky stack', () => {
  const rows = [0, 1, 2, 3, 4, 4].map((depth) => ({ depth }));
  const parentIndexes = createStickyRowModel(rows).parentIndexes;

  assert.deepEqual(
    getStickyViewportAncestorIndexes(rows, 18, 18, 10),
    [0, 1, 2, 3],
  );
});

test('pins the root immediately after contact, including fractional scroll positions', () => {
  const rows = [0, 1, 1].map((depth) => ({ depth }));
  const parentIndexes = createStickyRowModel(rows).parentIndexes;

  assert.deepEqual(
    getStickyViewportAncestorIndexes(rows, 0, 18, 10),
    [],
  );
  assert.deepEqual(
    getStickyViewportAncestorIndexes(rows, 0.25, 18, 10),
    [0],
  );
});

test('keeps scanning when the next row is only partially visible below sticky rows', () => {
  const rows = [0, 1, 1, 1].map((depth) => ({ depth }));
  const parentIndexes = createStickyRowModel(rows).parentIndexes;

  assert.deepEqual(
    getStickyViewportAncestorIndexes(rows, 20, 18, 10),
    [0],
  );
});

test('pins a nested parent immediately after it reaches the ancestor stack', () => {
  const rows = [0, 1, 1, 1, 2].map((depth) => ({ depth }));
  const parentIndexes = createStickyRowModel(rows).parentIndexes;

  assert.deepEqual(
    getStickyViewportAncestorIndexes(rows, 36, 18, 10),
    [0],
  );
  assert.deepEqual(
    getStickyViewportAncestorIndexes(rows, 36.25, 18, 10),
    [0, 3],
  );
});

test('keeps the deepest covered chain when a shallower sibling follows it', () => {
  const depths = [
    0,
    1,
    2,
    ...Array(12).fill(3),
    4,
    4,
    5,
    6,
    7,
    8,
    9,
    7,
    7,
    4,
    3,
  ];
  const rows = depths.map((depth) => ({ depth }));
  const parentIndexes = createStickyRowModel(rows).parentIndexes;

  assert.deepEqual(
    getStickyViewportAncestorIndexes(rows, 251.4, 18, 10),
    [0, 1, 2, 14, 16, 17, 18, 19, 20],
  );
});

test('keeps parsed-string ancestors sticky at the end of the document', async () => {
  const description = JSON.stringify({
    deltas: {
      _deltas: [{ ops: [{ insert: '\n', zoneId: '0', zoneType: 'Z' }] }],
    },
  });
  const value = { body: { Ticket: { Description: description } } };
  const parseCache = new ParseCache();
  parseCache.storeParsed(['body', 'Ticket', 'Description'], description, JSON.parse(description));
  const rows = await collectVisibleRows(value, {
    expansionMode: 'all',
    parseCache,
  });
  const parentIndexes = createStickyRowModel(rows).parentIndexes;
  const stickyIndexes = getStickyViewportAncestorIndexes(
    rows,
    3,
    18,
    10,
  );

  assert.deepEqual(
    stickyIndexes.map((index) => rows[index].key),
    ['$', 'body', 'Ticket', 'Description', 'deltas', '_deltas', 0, 'ops', 0],
  );
  assert.equal(rows[stickyIndexes[3]].parsed, true);
});

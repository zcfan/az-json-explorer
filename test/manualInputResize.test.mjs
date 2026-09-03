import assert from 'node:assert/strict';
import test from 'node:test';

import {
  hasExceededManualInputDragThreshold,
  resolveManualInputDrag,
  resizeManualInputHeight,
  shouldToggleManualInputAfterPointerGesture,
} from '../src/ui/manualInputResize.js';

test('manual input drag starts only after more than 3px of vertical movement', () => {
  assert.equal(
    hasExceededManualInputDragThreshold({
      startClientX: 10,
      startClientY: 10,
      clientX: 100,
      clientY: 13,
    }),
    false,
  );
  assert.equal(
    hasExceededManualInputDragThreshold({
      startClientX: 10,
      startClientY: 10,
      clientX: 10,
      clientY: 14,
    }),
    true,
  );
});

test('manual input drag resizes vertically', () => {
  assert.equal(
    resizeManualInputHeight({
      startHeight: 300,
      startClientY: 200,
      clientY: 260,
    }),
    360,
  );
  assert.equal(
    resizeManualInputHeight({
      startHeight: 120,
      startClientY: 200,
      clientY: 0,
    }),
    92,
  );
});

test('manual input drag collapses below usable height and parks the handle', () => {
  assert.deepEqual(
    resolveManualInputDrag({
      startHandleClientY: 240,
      startClientY: 250,
      clientY: 241,
      regionClientY: 100,
      expandedHandleOffset: 40,
      viewportHeight: 800,
    }),
    {
      expanded: false,
      height: 91,
      handleClientY: null,
    },
  );
});

test('collapsed manual input expands only after the drag provides 92px of usable height', () => {
  const drag = {
    startHandleClientY: 116,
    startClientY: 120,
    regionClientY: 100,
    expandedHandleOffset: 40,
    viewportHeight: 800,
  };

  assert.equal(
    resolveManualInputDrag({
      ...drag,
      clientY: 235,
    }).expanded,
    false,
  );
  assert.deepEqual(
    resolveManualInputDrag({
      ...drag,
      clientY: 236,
    }),
    {
      expanded: true,
      height: 92,
      handleClientY: 232,
    },
  );
});

test('manual input height never exceeds 30% of the viewport', () => {
  assert.equal(
    resizeManualInputHeight({
      startHeight: 300,
      startClientY: 200,
      clientY: 900,
      viewportHeight: 800,
    }),
    240,
  );
});

test('manual input drag parks both the input height and handle at the upper bound', () => {
  for (const viewportHeight of [800, 1324, 200]) {
    const height = Math.max(92, viewportHeight * 0.3);
    const drag = {
      startHandleClientY: 240,
      startClientY: 250,
      regionClientY: 100,
      expandedHandleOffset: 40,
      viewportHeight,
    };

    for (const overshoot of [0, 1, 300, 1000]) {
      assert.deepEqual(
        resolveManualInputDrag({
          ...drag,
          clientY: 150 + height + overshoot,
        }),
        {
          expanded: true,
          height,
          handleClientY: 140 + height,
        },
      );
    }
  }
});

test('manual input drag follows the pointer again when it returns within the upper bound', () => {
  const drag = {
    startHandleClientY: 380,
    startClientY: 390,
    regionClientY: 100,
    expandedHandleOffset: 40,
    viewportHeight: 800,
  };

  assert.equal(
    resolveManualInputDrag({ ...drag, clientY: 900 }).handleClientY,
    380,
  );
  assert.deepEqual(
    resolveManualInputDrag({ ...drag, clientY: 350 }),
    { expanded: true, height: 200, handleClientY: 340 },
  );
});

test('an undragged press anywhere on the resizer changes input visibility', () => {
  assert.equal(
    shouldToggleManualInputAfterPointerGesture({
      dragging: false,
    }),
    true,
  );
  assert.equal(
    shouldToggleManualInputAfterPointerGesture({
      dragging: true,
    }),
    false,
  );
});

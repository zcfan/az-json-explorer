// Closing rows belong to their opening node, but can never become ancestors.
// A container ends at the TOP of its closing row (the last content row's bottom).
export function createStickyRowModel(rows) {
  const parentIndexes = new Int32Array(rows.length);
  parentIndexes.fill(-1);
  const endIndexes = new Int32Array(rows.length);
  endIndexes.fill(rows.length);
  const stack = [];

  function finishToDepth(depth, endIndex) {
    while (stack.length > depth) {
      const index = stack.pop();
      if (index !== undefined) endIndexes[index] = endIndex;
    }
  }

  for (let index = 0; index < rows.length; index += 1) {
    const depth = rows[index]?.depth;
    if (!Number.isInteger(depth) || depth < 0) {
      finishToDepth(0, index);
      continue;
    }

    if (rows[index].rowType === 'close') {
      finishToDepth(depth + 1, index);
      parentIndexes[index] = stack[depth] ?? -1;
      finishToDepth(depth, index);
      endIndexes[index] = index + 1;
      continue;
    }

    finishToDepth(depth, index);
    if (depth > 0) {
      parentIndexes[index] = stack[depth - 1] ?? -1;
    }
    stack[depth] = index;
  }

  return { parentIndexes, endIndexes };
}

export function getStickyAncestorIndexes(parentIndexes, rowIndex, maxCount = 10) {
  if (
    !parentIndexes ||
    !Number.isInteger(rowIndex) ||
    rowIndex < 0 ||
    rowIndex >= parentIndexes.length ||
    !Number.isInteger(maxCount) ||
    maxCount <= 0
  ) {
    return [];
  }

  const indexes = [];
  let currentIndex = parentIndexes[rowIndex];
  while (currentIndex >= 0) {
    indexes.push(currentIndex);
    currentIndex = parentIndexes[currentIndex];
  }

  // Apply the cap from the root so deeper nodes never displace outer context.
  return indexes.reverse().slice(0, maxCount);
}

export function getStickyExitScrollTop(
  parentIndexes,
  rowIndex,
  rowHeight,
  maxCount = 10,
) {
  if (!Number.isFinite(rowHeight) || rowHeight <= 0) {
    return 0;
  }

  const ancestorCount = getStickyAncestorIndexes(
    parentIndexes,
    rowIndex,
    maxCount,
  ).length;
  return Math.max(0, (rowIndex - ancestorCount) * rowHeight);
}

export function getStickyViewportState(
  { parentIndexes, endIndexes },
  scrollTop,
  rowHeight,
  maxCount = 10,
) {
  if (
    !parentIndexes ||
    parentIndexes.length === 0 ||
    !Number.isFinite(scrollTop) ||
    scrollTop < 0 ||
    !Number.isFinite(rowHeight) ||
    rowHeight <= 0 ||
    !Number.isInteger(maxCount) ||
    maxCount <= 0
  ) {
    return { ancestors: [], height: 0 };
  }

  const topRowIndex = Math.min(
    Math.floor(scrollTop / rowHeight),
    parentIndexes.length - 1,
  );
  let ancestors = [];

  for (let offset = 0; offset <= maxCount + 1; offset += 1) {
    const rowIndex = topRowIndex + offset;
    if (rowIndex >= parentIndexes.length) {
      break;
    }

    const candidate = [];
    for (const ancestorIndex of getStickyAncestorIndexes(parentIndexes, rowIndex, maxCount)) {
      const slotTop = candidate.length * rowHeight;
      const coveredPixels = slotTop - (ancestorIndex * rowHeight - scrollTop);
      const endTop = endIndexes[ancestorIndex] * rowHeight - scrollTop;
      // Pin at the exact contact boundary. Waiting for a coverage threshold
      // lets the source row slide under the stack before snapping back down.
      if (coveredPixels <= 0 || endTop <= slotTop) {
        break;
      }
      candidate.push({
        rowIndex: ancestorIndex,
        top: Math.min(slotTop, endTop - rowHeight),
      });
      // A moving row is the innermost visible sticky ancestor.
      if (endTop < slotTop + rowHeight) break;
    }
    // Prefer the later branch when equally many ancestors are visible.
    if (
      candidate.length > ancestors.length ||
      (candidate.length === ancestors.length &&
        candidate.at(-1)?.rowIndex > ancestors.at(-1)?.rowIndex)
    ) {
      ancestors = candidate;
    }
  }

  const last = ancestors.at(-1);
  return { ancestors, height: last ? last.top + rowHeight : 0 };
}

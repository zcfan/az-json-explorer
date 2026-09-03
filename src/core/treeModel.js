import { appendPath, formatCopyPath, formatPath, pathKey } from './path.js';

export { formatCopyPath, formatPath, pathKey };

export function getNodeKind(value) {
  if (value === null) {
    return 'null';
  }

  if (Array.isArray(value)) {
    return 'array';
  }

  return typeof value;
}

export function getChildNodes(value, basePath = []) {
  if (Array.isArray(value)) {
    return value.map((childValue, index) => ({
      key: index,
      path: appendPath(basePath, index),
      value: childValue,
      kind: getNodeKind(childValue),
    }));
  }

  if (value && typeof value === 'object') {
    return Object.keys(value).map((key) => {
      const childValue = value[key];
      return {
        key,
        path: appendPath(basePath, key),
        value: childValue,
        kind: getNodeKind(childValue),
      };
    });
  }

  return [];
}

export function isExpandableValue(value) {
  if (Array.isArray(value)) {
    return value.length > 0;
  }

  return Boolean(value && typeof value === 'object' && Object.keys(value).length > 0);
}

function getEffectiveValue(value, path, parseCache) {
  if (
    typeof value === 'string' &&
    parseCache?.hasParsed(path) &&
    parseCache.getDisplayMode(path) === 'parsed'
  ) {
    return parseCache.getParsed(path);
  }

  return value;
}

function createRow({
  key,
  path,
  value,
  depth,
  expansionMode,
  expandedKeys,
  collapsedKeys,
  recursivelyExpanded,
  parseCache,
}) {
  const effectiveValue = getEffectiveValue(value, path, parseCache);
  const rowPathKey = pathKey(path);
  const parsed = effectiveValue !== value;
  const expandable = isExpandableValue(effectiveValue);
  const expanded =
    expandable &&
    !collapsedKeys.has(rowPathKey) &&
    (expansionMode === 'all' || recursivelyExpanded || expandedKeys.has(rowPathKey));

  return {
    rowType: 'node',
    key,
    path,
    pathKey: rowPathKey,
    labelPath: formatPath(path),
    value,
    effectiveValue,
    depth,
    kind: getNodeKind(value),
    effectiveKind: getNodeKind(effectiveValue),
    expandable,
    expanded,
    recursivelyExpanded,
    parsed,
    parseError: parseCache?.getError(path) ?? null,
  };
}

function waitForNextTurn() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function collectVisibleRows(rootValue, options = {}) {
  const {
    expansionMode = 'explicit',
    expandedKeys = new Set(),
    collapsedKeys = new Set(),
    recursiveExpandedKeys = new Set(),
    parseCache = null,
    rootPath = [],
    // Reuse only while the JSON tree and parsed display modes are unchanged.
    lineCountCache = new WeakMap(),
    yieldEvery = 500,
    maxRows = Number.POSITIVE_INFINITY,
  } = options;
  const rows = [];
  let visitedSinceYield = 0;

  async function yieldIfNeeded() {
    visitedSinceYield += 1;
    if (visitedSinceYield >= yieldEvery) {
      visitedSinceYield = 0;
      await waitForNextTurn();
    }
  }

  async function countLines(value, path) {
    const effectiveValue = getEffectiveValue(value, path, parseCache);
    const container = effectiveValue !== null && typeof effectiveValue === 'object';
    if (container && lineCountCache.has(effectiveValue)) {
      return lineCountCache.get(effectiveValue);
    }
    // Yield before descending so deep folded trees cannot exhaust the JS stack.
    await yieldIfNeeded();
    if (!container) return 1;

    let count = 1;
    let hasChildren = false;
    const array = Array.isArray(effectiveValue);
    for (const key in effectiveValue) {
      if (!Object.prototype.hasOwnProperty.call(effectiveValue, key)) continue;
      hasChildren = true;
      count += await countLines(effectiveValue[key], appendPath(path, array ? Number(key) : key));
    }
    if (hasChildren) count += 1; // Non-empty containers also own a closing row.
    lineCountCache.set(effectiveValue, count);
    return count;
  }

  async function appendRow(row) {
    rows.push(row);
    await yieldIfNeeded();
  }

  async function visit({ key, path, value, depth, lineNumber, withinRecursiveExpansion = false }) {
    if (rows.length >= maxRows) {
      return;
    }

    const recursivelyExpanded = withinRecursiveExpansion || recursiveExpandedKeys.has(pathKey(path));
    const row = createRow({
      key,
      path,
      value,
      depth,
      expansionMode,
      expandedKeys,
      collapsedKeys,
      recursivelyExpanded,
      parseCache,
    });
    row.lineNumber = lineNumber;
    row.subtreeLineCount = await countLines(value, path);
    await appendRow(row);

    if (!row.expanded || rows.length >= maxRows) {
      return;
    }

    const children = getChildNodes(row.effectiveValue, path);
    let childLineNumber = lineNumber + 1;
    for (const child of children) {
      await visit({
        key: child.key,
        path: child.path,
        value: child.value,
        depth: depth + 1,
        lineNumber: childLineNumber,
        withinRecursiveExpansion: recursivelyExpanded,
      });

      if (rows.length >= maxRows) {
        return;
      }
      childLineNumber += await countLines(child.value, child.path);
    }

    await appendRow({
      rowType: 'close',
      lineNumber: lineNumber + row.subtreeLineCount - 1,
      path: row.path,
      pathKey: row.pathKey,
      depth: row.depth,
      effectiveKind: row.effectiveKind,
    });
  }

  await visit({ key: '$', path: rootPath, value: rootValue, depth: 0, lineNumber: 1 });
  return rows;
}

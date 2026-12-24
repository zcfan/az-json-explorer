import { canParseStringAsJson } from '../core/parseCache.js';
import { createSourcePreview } from '../core/sourcePreview.js';
import {
  collectVisibleRows,
  formatCopyPath,
  formatPath,
  getNodeKind,
  pathKey,
} from '../core/treeModel.js';
import { searchJsonTree } from '../core/treeSearch.js';
import { countJsonNodesUpTo } from '../core/treeStats.js';
import { findTextMatches } from '../core/textSearch.js';
import {
  formatJavaScriptStringLiteral,
  formatJsonStringLiteral,
  formatValueForClipboard,
} from '../core/clipboard.js';
import { createHistoryStore } from './historyStore.js';

let retainedRootValue;
let lastPreview;
let retainedParseCache = new Map();
let retainedLineCountCache = null;
let retainedHistoryId = null;
const historyStore = createHistoryStore();
const MAX_DISPLAY_VALUE_LENGTH = 240;
const MAX_HISTORY_PREVIEW_LENGTH = 240;
const MAX_HISTORY_PREVIEW_SOURCE_LENGTH = 512;
const MAX_STRING_RANGE_LENGTH = 256 * 1024;
const MAX_STRING_RANGE_LINE_BREAKS = 2000;
const MAX_STRING_RANGE_SPANS = 4000;

function parseJson(text) {
  return JSON.parse(text);
}

function createHistoryPreview(text) {
  return text
    .slice(0, MAX_HISTORY_PREVIEW_SOURCE_LENGTH)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_HISTORY_PREVIEW_LENGTH);
}

async function readMessageText(message) {
  if (typeof message.text === 'string') {
    return message.text;
  }

  const fileLike = message.file ?? message.blob;
  if (fileLike && typeof fileLike.text === 'function') {
    return fileLike.text();
  }

  throw new Error('No JSON text or file was provided.');
}

async function readHistoryText(content) {
  return typeof content === 'string' ? content : content.text();
}

function summarizeContainer(value) {
  if (Array.isArray(value)) {
    return `[${value.length} items]`;
  }

  if (value && typeof value === 'object') {
    return `{${Object.keys(value).length} keys}`;
  }

  return formatJsonValue(value);
}

function summarizeString(value) {
  const completeValueBudget = MAX_DISPLAY_VALUE_LENGTH - 2;
  const truncatedValueBudget = MAX_DISPLAY_VALUE_LENGTH - 5;
  const encodedCharacters = [];
  let encodedLength = 0;
  let consumedLength = 0;

  for (const character of value) {
    const encodedCharacter = JSON.stringify(character).slice(1, -1);
    if (encodedLength + encodedCharacter.length > completeValueBudget) {
      break;
    }

    encodedCharacters.push(encodedCharacter);
    encodedLength += encodedCharacter.length;
    consumedLength += character.length;
  }

  const valueTruncated = consumedLength < value.length;
  while (valueTruncated && encodedLength > truncatedValueBudget) {
    encodedLength -= encodedCharacters.pop().length;
  }

  const escaped = encodedCharacters.join('');
  return {
    displayValue: valueTruncated ? `"${escaped}..."` : `"${escaped}"`,
    valueTruncated,
    valueLength: value.length,
  };
}

function formatJsonValue(value) {
  if (typeof value === 'string') {
    return summarizeString(value).displayValue;
  }

  if (Array.isArray(value)) {
    return `[${value.length} items]`;
  }

  if (value && typeof value === 'object') {
    return `{${Object.keys(value).length} keys}`;
  }

  return String(value);
}

function createRootSummary(value) {
  return {
    kind: Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value,
    displayValue: summarizeContainer(value),
    expandable:
      Array.isArray(value) ? value.length > 0 : Boolean(value && typeof value === 'object'),
  };
}

function createDisplayModeOverrides(message) {
  const overrides = new Map(
    (message.displayModeOverrides || []).map((entry) => [
      pathKey(entry.path),
      entry.mode,
    ]),
  );
  if (message.rootMode) {
    overrides.set(pathKey(message.rootPath || []), message.rootMode);
  }

  return overrides;
}

function getVisibleValueAtPath(rootValue, path, displayModeOverrides = new Map()) {
  let value = rootValue;
  let currentPath = [];

  for (const segment of path) {
    const parsedEntry = retainedParseCache.get(pathKey(currentPath));
    const displayMode =
      displayModeOverrides.get(pathKey(currentPath)) ?? parsedEntry?.displayMode;
    if (parsedEntry?.parsedValue !== undefined && displayMode === 'parsed') {
      value = parsedEntry.parsedValue;
    }

    if (value == null) {
      return undefined;
    }

    value = value[segment];
    currentPath = [...currentPath, segment];
  }

  return value;
}

function getEffectiveValueAtPath(rootValue, path, displayModeOverrides = new Map()) {
  const value = getVisibleValueAtPath(rootValue, path, displayModeOverrides);
  const parsedEntry = retainedParseCache.get(pathKey(path));
  const displayMode = displayModeOverrides.get(pathKey(path)) ?? parsedEntry?.displayMode;
  return parsedEntry?.parsedValue !== undefined && displayMode === 'parsed'
    ? parsedEntry.parsedValue
    : value;
}

function createCopyNodeResult(message) {
  if (retainedRootValue === undefined) {
    return {
      id: message.id,
      type: 'copy-node-result',
      ok: false,
      path: message.path,
      error: 'No parsed JSON is available to copy.',
    };
  }

  const displayModeOverrides = createDisplayModeOverrides(message);
  const sourceValue = getVisibleValueAtPath(
    retainedRootValue,
    message.path,
    displayModeOverrides,
  );
  const effectiveValue = getEffectiveValueAtPath(
    retainedRootValue,
    message.path,
    displayModeOverrides,
  );
  let text;

  if (message.format === 'raw-string') {
    if (typeof sourceValue !== 'string') {
      return {
        id: message.id,
        type: 'copy-node-result',
        ok: false,
        path: message.path,
        error: `Value at ${formatPath(message.path)} is not a string.`,
      };
    }

    text = sourceValue;
  } else if (message.format === 'value') {
    text = formatValueForClipboard(effectiveValue);
  } else if (typeof sourceValue !== 'string') {
    return {
      id: message.id,
      type: 'copy-node-result',
      ok: false,
      path: message.path,
      error: `Value at ${formatPath(message.path)} is not a string.`,
    };
  } else if (message.format === 'javascript-string-literal') {
    text = formatJavaScriptStringLiteral(sourceValue);
  } else if (message.format === 'json-string-literal') {
    text = formatJsonStringLiteral(sourceValue);
  } else {
    return {
      id: message.id,
      type: 'copy-node-result',
      ok: false,
      path: message.path,
      error: `Unknown copy format: ${message.format}`,
    };
  }

  return {
    id: message.id,
    type: 'copy-node-result',
    ok: true,
    path: message.path,
    text,
  };
}

function isHighSurrogate(code) {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code) {
  return code >= 0xdc00 && code <= 0xdfff;
}

function normalizeStringRangeStart(value, requestedOffset) {
  let offset = Math.max(0, Math.min(value.length, requestedOffset));

  if (
    offset > 0 &&
    offset < value.length &&
    isHighSurrogate(value.charCodeAt(offset - 1)) &&
    isLowSurrogate(value.charCodeAt(offset))
  ) {
    offset -= 1;
  }

  if (offset > 0 && value[offset - 1] === '\r' && value[offset] === '\n') {
    offset -= 1;
  }

  return offset;
}

function extendStringRangeEnd(value, requestedEnd) {
  let end = Math.max(0, Math.min(value.length, requestedEnd));

  if (
    end > 0 &&
    end < value.length &&
    isHighSurrogate(value.charCodeAt(end - 1)) &&
    isLowSurrogate(value.charCodeAt(end))
  ) {
    end += 1;
  }

  if (end > 0 && end < value.length && value[end - 1] === '\r' && value[end] === '\n') {
    end += 1;
  }

  return end;
}

function limitStringRangeByLineBreaks(value, offset, requestedEnd) {
  let lineBreaks = 0;

  for (let index = offset; index < requestedEnd; index += 1) {
    const character = value[index];
    if (character === '\r' && value[index + 1] === '\n') {
      lineBreaks += 1;
      index += 1;
    } else if (
      character === '\r' ||
      character === '\n' ||
      character === '\u2028' ||
      character === '\u2029'
    ) {
      lineBreaks += 1;
    }

    if (lineBreaks >= MAX_STRING_RANGE_LINE_BREAKS) {
      return index + 1;
    }
  }

  return requestedEnd;
}

// Reading and searching must use the same offsets. Copy always resolves the source.
function getStringView(message, path) {
  const overrides = createDisplayModeOverrides(message);
  const text = message.effective
    ? getEffectiveValueAtPath(retainedRootValue, path, overrides)
    : getVisibleValueAtPath(retainedRootValue, path, overrides);
  if (message.effective || typeof text !== 'string' || (!message.preview && !message.detectPreview)) {
    return { text };
  }
  if (lastPreview?.source !== text) {
    lastPreview = { source: text, text, ...createSourcePreview(text) };
  }
  // Advertise only previews that passed the full scanner and its limits.
  return message.preview ? lastPreview : { text, language: lastPreview.language };
}

function createReadStringRangeResult(message) {
  if (retainedRootValue === undefined) {
    return {
      id: message.id,
      type: 'read-string-range-result',
      ok: false,
      path: message.path,
      error: 'No parsed JSON is available to read.',
    };
  }

  const { text: value, language, syntax } = getStringView(message, message.path);
  if (typeof value !== 'string') {
    return {
      id: message.id,
      type: 'read-string-range-result',
      ok: false,
      path: message.path,
      error: `Value at ${formatPath(message.path)} is not a string.`,
    };
  }

  const requestedOffset = Number.isFinite(message.offset) ? Math.trunc(message.offset) : 0;
  const requestedLength = Number.isFinite(message.length)
    ? Math.trunc(message.length)
    : MAX_STRING_RANGE_LENGTH;
  const offset = normalizeStringRangeStart(value, requestedOffset);
  const length = Math.max(1, Math.min(MAX_STRING_RANGE_LENGTH, requestedLength));
  const requestedEnd = Math.min(value.length, offset + length);
  const lineBoundedEnd = limitStringRangeByLineBreaks(value, offset, requestedEnd);
  let nextOffset = extendStringRangeEnd(value, lineBoundedEnd);
  const spans = [];
  if (syntax) {
    for (const span of syntax) {
      if (span.start >= nextOffset) break;
      if (span.end <= offset) continue;
      if (spans.length >= MAX_STRING_RANGE_SPANS) {
        nextOffset = span.start;
        break;
      }
      spans.push(span);
    }
  }

  return {
    id: message.id,
    type: 'read-string-range-result',
    ok: true,
    path: message.path,
    text: value.slice(offset, nextOffset),
    ...(language ? { language } : {}),
    ...(syntax ? { syntax: spans } : {}),
    offset,
    nextOffset,
    totalLength: value.length,
    hasPrevious: offset > 0,
    hasNext: nextOffset < value.length,
  };
}

function addStringMatchLocations(value, matches, path) {
  let scanIndex = 0;
  let lineNumber = 1;
  let lineStart = 0;

  return matches.map((match) => {
    while (scanIndex < match.index) {
      const character = value[scanIndex];
      if (character === '\r' && value[scanIndex + 1] === '\n') {
        scanIndex += 2;
        lineNumber += 1;
        lineStart = scanIndex;
      } else {
        scanIndex += 1;
        if (
          character === '\r' ||
          character === '\n' ||
          character === '\u2028' ||
          character === '\u2029'
        ) {
          lineNumber += 1;
          lineStart = scanIndex;
        }
      }
    }

    return {
      ...match,
      path,
      pathKey: pathKey(path),
      pathLabel: formatPath(path),
      source: 'value',
      kind: 'string',
      valueIndex: match.index,
      lineNumber,
      lineStart,
    };
  });
}

async function createSearchStringResult(message) {
  if (retainedRootValue === undefined) {
    return {
      id: message.id,
      type: 'search-string-result',
      ok: false,
      error: 'No parsed JSON is available to search.',
    };
  }

  const path = message.path || [];
  const { text: value } = getStringView(message, path);
  if (typeof value !== 'string') {
    return {
      id: message.id,
      type: 'search-string-result',
      ok: false,
      path,
      error: `Value at ${formatPath(path)} is not a string.`,
    };
  }

  const result = await findTextMatches(value, message.query, {
    caseSensitive: message.caseSensitive,
    maxResults: message.maxResults,
    chunkSize: message.stringChunkSize,
  });

  return {
    id: message.id,
    type: 'search-string-result',
    ok: true,
    path,
    result: {
      ...result,
      matches: addStringMatchLocations(value, result.matches, path),
    },
  };
}

function createParseCacheAdapter(displayModeOverrides = new Map()) {
  // Row counting yields; keep its parse modes stable if another request changes them.
  const entries = new Map([...retainedParseCache].map(([key, entry]) => [key, { ...entry }]));
  return {
    hasParsed(path) {
      return entries.get(pathKey(path))?.parsedValue !== undefined;
    },
    getParsed(path) {
      return entries.get(pathKey(path))?.parsedValue;
    },
    getDisplayMode(path) {
      const key = pathKey(path);
      return displayModeOverrides.get(key) ?? entries.get(key)?.displayMode ?? 'raw';
    },
    getError(path) {
      return entries.get(pathKey(path))?.error ?? null;
    },
  };
}

function getLineCountCache(displayModeOverrides) {
  const key = JSON.stringify([...displayModeOverrides]);
  if (retainedLineCountCache?.key !== key) {
    retainedLineCountCache = { key, counts: new WeakMap() };
  }
  return retainedLineCountCache.counts;
}

function createDisplayRow(row, parseCache) {
  if (row.rowType === 'close') {
    return {
      ...row,
      displayValue: row.effectiveKind === 'array' ? ']' : '}',
    };
  }
  const parsedValue = parseCache.getParsed(row.path);
  const isContainer = row.effectiveKind === 'array' || row.effectiveKind === 'object';
  const openingBracket = row.effectiveKind === 'array' ? '[' : '{';
  const closingBracket = row.effectiveKind === 'array' ? ']' : '}';
  const valueSummary =
    row.parsed || typeof row.value !== 'string'
      ? {
          displayValue: isContainer
            ? row.expanded
              ? openingBracket
              : row.expandable
                ? `${openingBracket}…${closingBracket} ${formatJsonValue(row.effectiveValue).slice(1, -1)}`
                : `${openingBracket}${closingBracket}`
            : row.parsed
              ? summarizeContainer(row.effectiveValue)
              : formatJsonValue(row.value),
          valueTruncated: false,
          valueLength: typeof row.value === 'string' ? row.value.length : null,
        }
      : summarizeString(row.value);

  return {
    rowType: row.rowType,
    lineNumber: row.lineNumber,
    key: row.key,
    path: row.path,
    pathKey: row.pathKey,
    labelPath: row.labelPath,
    copyPath: formatCopyPath(row.path, parseCache),
    depth: row.depth,
    kind: row.kind,
    effectiveKind: row.effectiveKind,
    expandable: row.expandable,
    expanded: row.expanded,
    recursivelyExpanded: row.recursivelyExpanded,
    parsed: row.parsed,
    hasParsed: parseCache.hasParsed(row.path),
    parsedKind: parsedValue === undefined ? null : getNodeKind(parsedValue),
    canParseAsJson: typeof row.value === 'string' && canParseStringAsJson(row.value),
    parseError: row.parseError,
    ...valueSummary,
  };
}

async function createParseResult(message, resultType, { retainRoot = false } = {}) {
  try {
    const text = await readMessageText(message);
    const value = parseJson(text);
    if (retainRoot) {
      retainedRootValue = value;
      lastPreview = null;
      retainedParseCache = new Map();
      retainedLineCountCache = null;
      retainedHistoryId = null;
    }

    const response = {
      id: message.id,
      type: resultType,
      ok: true,
      path: message.path,
    };

    if (retainRoot) {
      response.root = createRootSummary(value);
      if (Number.isFinite(message.nodeCountLimit)) {
        response.nodeCount = countJsonNodesUpTo(value, message.nodeCountLimit);
      }
      if (message.historyEntry) {
        try {
          const historyItem = await historyStore.add({
            title: String(message.historyEntry.title || 'Untitled JSON'),
            sourceType:
              message.historyEntry.sourceType === 'file' ? 'file' : 'manual',
            content: message.file ?? message.blob ?? text,
            preview: createHistoryPreview(text),
          });
          retainedHistoryId = historyItem.id;
          response.historyId = historyItem.id;
        } catch (error) {
          response.historyError =
            error instanceof Error ? error.message : String(error);
        }
      }
    } else {
      response.value = value;
    }

    return response;
  } catch (error) {
    if (retainRoot) {
      retainedRootValue = undefined;
      lastPreview = null;
      retainedParseCache = new Map();
      retainedLineCountCache = null;
      retainedHistoryId = null;
    }

    return {
      id: message.id,
      type: resultType,
      ok: false,
      path: message.path,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function createStringParseResult(message) {
  retainedLineCountCache = null;
  const sourceValue = getVisibleValueAtPath(
    retainedRootValue,
    message.path,
    createDisplayModeOverrides(message),
  );
  const key = pathKey(message.path);

  if (typeof sourceValue !== 'string') {
    retainedParseCache.set(key, {
      parsedValue: retainedParseCache.get(key)?.parsedValue,
      displayMode: 'raw',
      error: `Value at ${formatPath(message.path)} is not a string.`,
      path: [...message.path],
    });
    return {
      id: message.id,
      type: 'parse-string-result',
      ok: false,
      path: message.path,
      error: retainedParseCache.get(key).error,
    };
  }

  try {
    const parsedValue = parseJson(sourceValue);
    const displayMode =
      message.activateDisplay === false
        ? retainedParseCache.get(key)?.displayMode ?? 'raw'
        : 'parsed';
    retainedParseCache.set(key, {
      parsedValue,
      displayMode,
      error: null,
      path: [...message.path],
    });
    return {
      id: message.id,
      type: 'parse-string-result',
      ok: true,
      path: message.path,
      displayMode,
      parsedKind: getNodeKind(parsedValue),
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (message.activateDisplay !== false) {
      retainedParseCache.set(key, {
        parsedValue: retainedParseCache.get(key)?.parsedValue,
        displayMode: 'raw',
        error: errorMessage,
        path: [...message.path],
      });
    }
    return {
      id: message.id,
      type: 'parse-string-result',
      ok: false,
      path: message.path,
      error: errorMessage,
    };
  }
}

function getRetainedParsedPaths() {
  return [...retainedParseCache.entries()]
    .filter(([, entry]) => entry.parsedValue !== undefined)
    .map(([key, entry]) => [...(entry.path || JSON.parse(key))])
    .sort((left, right) => left.length - right.length);
}

function restoreParsedPaths(parsedPaths) {
  const restoredPaths = [];
  for (const path of [...(parsedPaths || [])].sort(
    (left, right) => left.length - right.length,
  )) {
    const result = createStringParseResult({
      id: 'restore-history-parse-string',
      path,
      activateDisplay: false,
      displayModeOverrides: restoredPaths.map((restoredPath) => ({
        path: restoredPath,
        mode: 'parsed',
      })),
    });
    if (result.ok) {
      restoredPaths.push(path);
    }
  }
}

async function createOpenHistoryResult(message) {
  try {
    const record = await historyStore.get(message.historyId);
    if (!record) {
      return {
        id: message.id,
        type: 'open-history-result',
        ok: false,
        error: 'History entry was not found.',
      };
    }

    const text = await readHistoryText(record.content);
    const value = parseJson(text);
    retainedRootValue = value;
    lastPreview = null;
    retainedParseCache = new Map();
    retainedLineCountCache = null;
    retainedHistoryId = record.id;
    restoreParsedPaths(record.session?.parsedPaths);

    const response = {
      id: message.id,
      type: 'open-history-result',
      ok: true,
      historyId: record.id,
      title: record.title,
      sourceType: record.sourceType,
      lastViewedAt: record.lastViewedAt,
      root: createRootSummary(value),
      session: record.session || null,
    };
    if (Number.isFinite(message.nodeCountLimit)) {
      response.nodeCount = countJsonNodesUpTo(value, message.nodeCountLimit);
    }
    return response;
  } catch (error) {
    retainedRootValue = undefined;
    retainedParseCache = new Map();
    retainedLineCountCache = null;
    retainedHistoryId = null;
    return {
      id: message.id,
      type: 'open-history-result',
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function handleWorkerMessage(message) {
  if (message?.type === 'parse-root') {
    return createParseResult(message, 'parse-root-result', { retainRoot: true });
  }

  if (message?.type === 'list-history') {
    try {
      const page = await historyStore.list({
        cursor: message.cursor,
        limit: message.limit,
      });
      return {
        id: message.id,
        type: 'list-history-result',
        ok: true,
        ...page,
      };
    } catch (error) {
      return {
        id: message.id,
        type: 'list-history-result',
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (message?.type === 'save-history-session') {
    const historyId = message.historyId || retainedHistoryId;
    if (!historyId) {
      return {
        id: message.id,
        type: 'save-history-session-result',
        ok: false,
        error: 'No history-backed JSON is active.',
      };
    }

    try {
      const saved = await historyStore.updateSession(historyId, {
        ...(message.session || {}),
        parsedPaths: getRetainedParsedPaths(),
      });
      return {
        id: message.id,
        type: 'save-history-session-result',
        ok: saved,
        historyId,
        ...(saved ? {} : { error: 'History entry was not found.' }),
      };
    } catch (error) {
      return {
        id: message.id,
        type: 'save-history-session-result',
        ok: false,
        historyId,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (message?.type === 'open-history') {
    return createOpenHistoryResult(message);
  }

  if (message?.type === 'copy-history-text') {
    try {
      const record = await historyStore.get(message.historyId);
      if (!record) {
        throw new Error('History entry was not found.');
      }
      return {
        id: message.id,
        type: 'copy-history-text-result',
        ok: true,
        text: await readHistoryText(record.content),
      };
    } catch (error) {
      return {
        id: message.id,
        type: 'copy-history-text-result',
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (message?.type === 'delete-history-entry') {
    try {
      await historyStore.delete(message.historyId);
      if (retainedHistoryId === message.historyId) {
        retainedHistoryId = null;
      }
      return { id: message.id, type: 'delete-history-entry-result', ok: true };
    } catch (error) {
      return {
        id: message.id,
        type: 'delete-history-entry-result',
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (message?.type === 'mark-history-viewed') {
    const historyId = message.historyId || retainedHistoryId;
    if (!historyId || historyId !== retainedHistoryId) {
      return {
        id: message.id,
        type: 'mark-history-viewed-result',
        ok: false,
        error: 'The history entry is not active.',
      };
    }

    try {
      const item = await historyStore.markViewed(historyId);
      return {
        id: message.id,
        type: 'mark-history-viewed-result',
        ok: Boolean(item),
        historyId,
        ...(item ? { item } : { error: 'History entry was not found.' }),
      };
    } catch (error) {
      return {
        id: message.id,
        type: 'mark-history-viewed-result',
        ok: false,
        historyId,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (message?.type === 'cleanup-history') {
    try {
      const keep = Math.max(0, Math.floor(Number(message.keep) || 0));
      const result = await historyStore.cleanup(keep);
      const activeHistoryRetained =
        !retainedHistoryId || result.keptIds.includes(retainedHistoryId);
      if (!activeHistoryRetained) {
        retainedHistoryId = null;
      }
      return {
        id: message.id,
        type: 'cleanup-history-result',
        ok: true,
        deletedCount: result.deletedCount,
        activeHistoryRetained,
      };
    } catch (error) {
      return {
        id: message.id,
        type: 'cleanup-history-result',
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (message?.type === 'parse-string') {
    if (message.text !== undefined) {
      return createParseResult(message, 'parse-string-result');
    }

    return createStringParseResult(message);
  }

  if (message?.type === 'toggle-parsed-display') {
    const key = pathKey(message.path);
    const existing = retainedParseCache.get(key);
    if (!existing || existing.parsedValue === undefined) {
      return {
        id: message.id,
        type: 'toggle-parsed-display-result',
        ok: false,
        path: message.path,
        error: 'No parsed value is cached for this path.',
      };
    }

    existing.displayMode = existing.displayMode === 'parsed' ? 'raw' : 'parsed';
    retainedLineCountCache = null;
    existing.error = null;
    return {
      id: message.id,
      type: 'toggle-parsed-display-result',
      ok: true,
      path: message.path,
      displayMode: existing.displayMode,
    };
  }

  if (message?.type === 'copy-node') {
    return createCopyNodeResult(message);
  }

  if (message?.type === 'read-string-range') {
    return createReadStringRangeResult(message);
  }

  if (message?.type === 'search-string') {
    return createSearchStringResult(message);
  }

  if (message?.type === 'collect-visible-rows') {
    if (retainedRootValue === undefined) {
      return {
        id: message.id,
        type: 'collect-visible-rows-result',
        ok: false,
        error: 'No parsed JSON is available to render.',
      };
    }

    const maxRows = message.maxRows ?? Number.POSITIVE_INFINITY;
    const rootPath = message.rootPath || [];
    const displayModeOverrides = createDisplayModeOverrides(message);
    const parseCache = createParseCacheAdapter(displayModeOverrides);
    const rootValue = getVisibleValueAtPath(
      retainedRootValue,
      rootPath,
      displayModeOverrides,
    );
    const rows = await collectVisibleRows(rootValue, {
      expansionMode: message.expansionMode ?? 'explicit',
      expandedKeys: new Set(message.expandedKeys || []),
      collapsedKeys: new Set(message.collapsedKeys || []),
      recursiveExpandedKeys: new Set(message.recursiveExpandedKeys || []),
      maxRows,
      parseCache,
      rootPath,
      lineCountCache: getLineCountCache(displayModeOverrides),
      yieldEvery: message.yieldEvery ?? 500,
    });

    return {
      id: message.id,
      type: 'collect-visible-rows-result',
      ok: true,
      rows: rows.map((row) => createDisplayRow(row, parseCache)),
      totalLineCount: rows[0]?.subtreeLineCount ?? 0,
      truncated: rows.length >= maxRows,
    };
  }

  if (message?.type === 'search-tree') {
    if (retainedRootValue === undefined) {
      return {
        id: message.id,
        type: 'search-tree-result',
        ok: false,
        error: 'No parsed JSON is available to search.',
      };
    }

    return {
      id: message.id,
      type: 'search-tree-result',
      ok: true,
      result: await searchJsonTree(
        getVisibleValueAtPath(
          retainedRootValue,
          message.rootPath || [],
          createDisplayModeOverrides(message),
        ),
        message.query,
        {
          caseSensitive: message.caseSensitive,
          maxResults: message.maxResults,
          longStringThreshold: message.longStringThreshold,
          stringChunkSize: message.stringChunkSize,
          parseCache: createParseCacheAdapter(createDisplayModeOverrides(message)),
          rootPath: message.rootPath || [],
        },
      ),
    };
  }

  return {
    id: message?.id,
    type: 'error',
    ok: false,
    error: `Unknown worker message type: ${message?.type}`,
  };
}

function attachBrowserWorker() {
  globalThis.addEventListener('message', async (event) => {
    globalThis.postMessage(await handleWorkerMessage(event.data));
  });
}

async function attachNodeWorker() {
  const { parentPort } = await import('node:worker_threads');
  parentPort.on('message', async (message) => {
    parentPort.postMessage(await handleWorkerMessage(message));
  });
}

if (typeof globalThis.addEventListener === 'function' && typeof globalThis.postMessage === 'function') {
  attachBrowserWorker();
} else {
  await attachNodeWorker();
}

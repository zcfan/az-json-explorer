export function createStringSearchSegments(text, absoluteOffset, matches, selectedIndex, syntax) {
  const source = String(text ?? '');
  const pageStart = Math.max(0, absoluteOffset || 0);
  const pageEnd = pageStart + source.length;
  const segments = [];
  let cursor = 0;

  matches.forEach((match, matchIndex) => {
    const matchStart = match.valueIndex;
    const matchEnd = matchStart + match.length;
    if (matchEnd <= pageStart || matchStart >= pageEnd) {
      return;
    }

    const start = Math.max(cursor, Math.max(0, matchStart - pageStart));
    const end = Math.min(source.length, matchEnd - pageStart);
    if (start > cursor) {
      segments.push({
        text: source.slice(cursor, start),
        highlighted: false,
        current: false,
      });
    }
    if (end > start) {
      segments.push({
        text: source.slice(start, end),
        highlighted: true,
        current: matchIndex === selectedIndex,
      });
      cursor = end;
    }
  });

  if (cursor < source.length || segments.length === 0) {
    segments.push({
      text: source.slice(cursor),
      highlighted: false,
      current: false,
    });
  }

  return syntax?.length ? applySyntax(segments, pageStart, syntax) : segments;
}

// Find the first token crossing this line. Search marks take precedence even
// when a single match spans several tokens.
function applySyntax(segments, offset, syntax) {
  let index = 0;
  let high = syntax.length;
  while (index < high) {
    const mid = (index + high) >> 1;
    if (syntax[mid].end <= offset) index = mid + 1;
    else high = mid;
  }
  const result = [];
  for (const segment of segments) {
    const start = offset;
    const end = start + segment.text.length;
    if (segment.highlighted) {
      result.push(segment);
      offset = end;
      continue;
    }
    while (offset < end) {
      while (syntax[index]?.end <= offset) index++;
      const token = syntax[index];
      const inside = token && token.start <= offset;
      const next = Math.min(end, inside ? token.end : token?.start ?? end);
      result.push({
        ...segment,
        text: segment.text.slice(offset - start, next - start),
        kind: inside ? token.kind : null,
      });
      offset = next;
    }
  }
  return result;
}

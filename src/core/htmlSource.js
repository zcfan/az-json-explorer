// Tokenize source only. Even an inert DOM parser can request external resources.
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const VERBATIM = new Set('pre code textarea script style title xmp iframe'.split(' '));
const BLOCK = new Set((
  'html head body main header footer nav section article aside div p h1 h2 h3 h4 h5 h6 ' +
  'ol ul li dl dt dd table thead tbody tfoot tr th td caption colgroup form fieldset ' +
  'blockquote figure figcaption address details summary dialog template select option ' +
  'hr pre script style title link meta'
).split(' '));
const HTML = new Set([
  ...VOID, ...VERBATIM, ...BLOCK,
  ...('a abbr audio b bdi bdo button canvas cite data datalist del dfn em i ins kbd label ' +
    'legend map mark menu meter noscript object optgroup output picture progress q rp rt ' +
    'ruby s samp search slot small span strong sub sup svg time u var video').split(' '),
]);

const MAX_SPANS = 32000;
const MAX_DEPTH = 128;
const MAX_OUTPUT_LENGTH = 2 * 1024 * 1024;
const TAG = /<(\/?)([a-z][\w:-]*)(?=[\s/>])/iy;
const ATTR = /\s+([^\s"'<>/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?/y;
const END = /\s*(\/?)>/y;
const SPECIAL = /<!--[\s\S]*?-->|<!doctype\s+html(?:\s+[^>]*)?>/iy;

function at(pattern, text, index) {
  pattern.lastIndex = index;
  return pattern.exec(text);
}

function readTag(text, start, syntax) {
  const special = at(SPECIAL, text, start);
  if (special) {
    const end = SPECIAL.lastIndex;
    syntax.push({ start, end, kind: 'comment' });
    return { start, end, block: true };
  }
  const match = at(TAG, text, start);
  if (!match) return null;
  const closing = Boolean(match[1]);
  const name = match[2].toLowerCase();
  let cursor = TAG.lastIndex;
  let preserve = false;
  syntax.push({ start, end: cursor, kind: 'tag' });
  while (!closing) {
    const attr = at(ATTR, text, cursor);
    if (!attr) break;
    cursor = ATTR.lastIndex;
    const key = attr.index + attr[0].indexOf(attr[1]);
    syntax.push({ start: key, end: key + attr[1].length, kind: 'attribute' });
    if (attr[2]) {
      syntax.push({ start: cursor - attr[2].length, end: cursor, kind: 'string' });
      if (attr[1].toLowerCase() === 'style' && /white-space\s*:\s*(pre|break-spaces)/i.test(attr[2])) {
        preserve = true;
      }
    }
    if (syntax.length > MAX_SPANS) return null;
  }
  const tail = at(END, text, cursor);
  if (!tail || (closing && tail[1])) return null;
  const end = END.lastIndex;
  syntax.push({ start: end - 1 - tail[1].length, end, kind: 'tag' });
  return {
    start, end, name, closing, preserve, block: BLOCK.has(name),
    opening: !closing && !tail[1] && !VOID.has(name),
  };
}

// Defer indentation until we know whether a parent mixes text and elements.
// Keep adjacent inline siblings together and never rewrite text or attributes.
export function previewHtml(source) {
  const text = source.trim();
  if (!text.startsWith('<') || !text.endsWith('>')) return null;

  const root = { block: true };
  const stack = [root];
  const syntax = [];
  const gaps = [];
  let cursor = 0;
  let previous;
  let recognized = false;
  while (cursor < text.length) {
    const parent = stack.at(-1);
    const verbatim = VERBATIM.has(parent.name);
    let start;
    if (verbatim) {
      const close = new RegExp('</' + parent.name + '\\s*>', 'ig');
      close.lastIndex = cursor;
      start = close.exec(text)?.index;
    } else {
      start = text.indexOf('<', cursor);
      while (start >= 0 && !/[a-z!/]/i.test(text[start + 1])) {
        start = text.indexOf('<', start + 1);
      }
    }
    if (start == null || start < 0) return null;
    const spanIndex = syntax.length;
    const tag = readTag(text, start, syntax);
    if (!tag || syntax.length > MAX_SPANS) return null;
    if (tag.closing && parent.name !== tag.name) return null;
    if (parent === root && tag.name) {
      if (!HTML.has(tag.name)) return null;
      recognized = true;
    }
    const gap = text.slice(cursor, start);
    if (verbatim || /[^ \t\r\n\f]/.test(gap)) {
      if (parent === root) return null;
      parent.mixed = true;
    } else if (
      previous && parent.block && !parent.preserve && !(previous.opening && tag.closing) &&
      (previous.opening || tag.closing || previous.block || tag.block)
    ) {
      const depth = stack.length - (tag.closing ? 2 : 1);
      gaps.push({ parent, depth, start: cursor, end: start, spanIndex });
    }
    if (tag.closing) stack.pop();
    if (tag.opening) {
      if (stack.length > MAX_DEPTH) return null;
      if (parent.preserve) tag.preserve = true;
      stack.push(tag);
    }
    previous = tag;
    cursor = tag.end;
  }
  if (!recognized || stack.length !== 1) return null;

  const parts = [];
  let shift = 0;
  let offset = 0;
  let gapIndex = 0;
  for (const [index, span] of syntax.entries()) {
    const gap = gaps[gapIndex];
    if (gap?.spanIndex === index) {
      gapIndex++;
      if (!gap.parent.mixed) {
        const indent = '\n' + '  '.repeat(gap.depth);
        parts.push(text.slice(offset, gap.start), indent);
        offset = gap.end;
        shift += indent.length - (gap.end - gap.start);
        if (text.length + shift > MAX_OUTPUT_LENGTH) return null;
      }
    }
    span.start += shift;
    span.end += shift;
  }
  parts.push(text.slice(offset));
  return { text: parts.join(''), syntax };
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { createSourcePreview } from '../src/core/sourcePreview.js';
import { createStringSearchSegments } from '../src/ui/stringSearchHighlight.js';

test('formats documents and fragments without normalizing tag source', () => {
  const input = '<!DOCTYPE html><HTML><body><!-- note --><img alt="a > b" disabled><p>Hi &amp; 😀</p></body></HTML>';
  const { language, text, syntax } = createSourcePreview(input);
  assert.equal(language, 'html');
  assert.equal(text, [
    '<!DOCTYPE html>', '<HTML>', '  <body>', '    <!-- note -->',
    '    <img alt="a > b" disabled>', '    <p>Hi &amp; 😀</p>', '  </body>', '</HTML>',
  ].join('\n'));
  const ofKind = (kind) => syntax.filter((s) => s.kind === kind).map((s) => text.slice(s.start, s.end));
  assert.deepEqual(ofKind('attribute'), ['alt', 'disabled']);
  assert.deepEqual(ofKind('string'), ['"a > b"']);
  assert.deepEqual(ofKind('comment'), ['<!DOCTYPE html>', '<!-- note -->']);
  assert.ok(ofKind('tag').includes('</HTML'));
  assert.equal(createSourcePreview(' <div>  <b>ok</b></div><br/> ').text,
    '<div>\n  <b>ok</b>\n</div>\n<br/>');
  assert.equal(createSourcePreview('<input value=test>').language, 'html');
});

test('leaves mixed content, inline spacing and verbatim bodies intact', () => {
  for (const source of [
    '<p>   Hello <strong><i>there</i></strong>!\t </p>',
    '<p>1 < 2 &amp; 2 > 1</p>',
    '<div style="white-space: pre-wrap"><div>   <i>1</i>   </div></div>',
    '<a href="/">One</a> <a>Two</a><span>Three</span>',
    '<pre>   <b>one</b>\r\n  <b>two</b>\t </pre>',
    '<textarea> \n  3 < 4 && 5 > 2  </textarea>',
    '<script>if (a < b) {\n  alert("<p>");\n}</script>',
    '<style>\n x > y { background: url(https://example.invalid) }\n</style>',
    '<code> a   b \n  c </code>',
  ]) {
    assert.equal(createSourcePreview('<section>' + source + '</section>').text,
      '<section>\n  ' + source + '\n</section>');
  }
});

test('rejects JSON candidates, angle-bracket prose, malformed or excessive markup', () => {
  for (const value of [
    '  {"html":"<div>ok</div>"} ', '["<hr>"]', '{bad}<i>ok</i>', '  a < b > c  ',
    '<T>', '<user@example.com>', '<div>', '<name>John</name>', '<p>a</p> text <p>b</p>',
    '<!-- a -->', '<div><p></div>', '<p title="broken></p>', '<script>alert(1)',
    '<div>'.repeat(129) + '</div>'.repeat(129), '<br>'.repeat(17000),
    '<p>' + 'x'.repeat(1024 * 1024) + '</p>',
  ]) assert.equal(createSourcePreview(value), null, value.slice(0, 50));
});

test('clips syntax to a partial line, with search taking priority across tokens', () => {
  const { text, syntax } = createSourcePreview('<p title="hey">hi</p>');
  const segments = createStringSearchSegments(text.slice(4, -1), 4,
    [{ valueIndex: 6, length: 5 }], 0, syntax);
  assert.equal(segments.map((part) => part.text).join(''), text.slice(4, -1));
  assert.equal(segments[0].kind, 'attribute');
  assert.equal(segments[1].current, true);
  assert.equal(segments[1].text, 'le="h');
  assert.equal(segments[2].kind, 'string');
  assert.equal(segments.at(-1).kind, 'tag');
});

import { writeFileSync } from 'node:fs';

function makeRows(prefix, count = 24) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${String(index + 1).padStart(3, '0')}`,
    title: `第 ${index + 1} 条：滚动时检查上方祖先路径是否稳定`,
    status: ['queued', 'running', 'completed'][index % 3],
    progress: index % 101,
    enabled: index % 2 === 0,
    optional: null,
    details: {
      owner: `demo-user-${index % 5}`,
      tags: ['sticky', prefix, `row-${index + 1}`],
      message: `${prefix} / ${index + 1}：用于识别当前分支；点击固定祖先应返回对应原始行。`,
    },
  }));
}

let deep = { leafRows: makeRows('deep-leaf', 40) };
for (let level = 12; level >= 1; level -= 1) {
  deep = {
    [`level_${String(level).padStart(2, '0')}`]: {
      enter: `进入第 ${level} 层`,
      ...deep,
      exit: `离开第 ${level} 层，检查固定祖先逐层退出`,
    },
  };
}

const demo = {
  demo: 'Sticky scroll context — synthetic test data',
  scenarios: [
    '01：连续长列表，确认祖先固定稳定',
    '02：兄弟分支切换，确认祖先路径及时替换',
    '03：超过 10 层嵌套，确认从根节点起只固定前 10 个祖先，更深父级不挤掉根节点',
    '04：特殊字符与长 key，检查路径和横向滚动',
    '05：对 payload 执行 Parse as JSON，检查 parsed 祖先标记',
    '06：空容器和基本类型，以及文档尾部边界',
  ],
  '01_long_list': { section: '长列表开始', rows: makeRows('long-list', 60), end: '长列表结束' },
  '02_sibling_branches': Object.fromEntries(['alpha', 'beta', 'gamma'].map((name) => [name, {
    label: `当前分支：${name}`,
    batches: [
      { name: `${name}-batch-A`, records: makeRows(`${name}-A`, 16) },
      { name: `${name}-batch-B`, records: makeRows(`${name}-B`, 16) },
    ],
    end: `${name} 分支结束，下方应切换祖先上下文`,
  }])),
  '03_deep_context': deep,
  '04_special_keys': {
    'key.with.dots': {
      'key[with]brackets': {
        '中文 空格 "引号" / slash ~ tilde': {
          'very_long_ancestor_key_for_horizontal_scroll_context_abcdefghijklmnopqrstuvwxyz_0123456789': {
            rows: makeRows('special-key', 24),
            longText: '长文本：检查横向滚动时固定祖先与树行的对齐。'.repeat(40),
          },
        },
      },
    },
  },
  '05_parsed_string_context': {
    instruction: '点击 payload 旁的 Parse as JSON，再展开解析结果并滚动。',
    payload: JSON.stringify({ envelope: { batches: [
      { name: 'parsed-A', records: makeRows('parsed-A', 24) },
      { name: 'parsed-B', records: makeRows('parsed-B', 24) },
    ] } }),
  },
  '06_end_boundary': {
    emptyObject: {},
    emptyArray: [],
    primitives: [null, true, false, 0, -1, 3.14, '', '最后一个基本类型'],
    finalRows: makeRows('end', 20),
    end: '文档结束：向上滚动，检查固定上下文恢复；点击固定祖先检查定位。',
  },
};

const output = new URL('./sticky-scroll-demo.json', import.meta.url);
const json = `${JSON.stringify(demo, null, 2)}\n`;
writeFileSync(output, json);
console.log(`${output.pathname}: ${json.split('\n').length - 1} lines, ${Buffer.byteLength(json)} bytes`);

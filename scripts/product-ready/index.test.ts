/**
 * `scripts/product-ready/` の入口 `index.mjs` を子プロセスで呼び、差し替えと除外の書き込みを通しで試す。
 *
 * ツリーは `fakeRoot()` で作る。`index.mjs` は import すると底の 1 行がそのまま走るので、ここでは読まない。
 * `plan`、`skeletonFor`、`remove` の単体は `targets.test.ts` で試す。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ONLY_FLAG,
  RUN_FLAG,
  configLine,
  countLine,
  fakeRoot,
  testExcludeLine,
  writeFile,
  writeJson,
} from '../../test/scripts.fixture.ts';
import { blockUnder } from './blocks.mjs';
import { makeIssueDirs } from './product-ready.fixture.ts';

// 入口は子プロセスで直に呼ぶ。`.mjs` を import すると底の 1 行がそのまま走るので、ここでは読まない。

const INDEX = join(process.cwd(), 'scripts', 'product-ready', 'index.mjs');
const RULES = join(process.cwd(), 'rules');
const VITEST_CONFIG_AT = 'vitest.config.ts';
const TEST_EXCLUDE_AT = join('scripts', 'product-ready', 'test-exclude.json');
const ISSUE_DIR = 'issue';
const ISSUES_LABEL = 'issues';
const REPLACE_LABEL = 'replace';
const RULE_FILES = ['roadmap.md', 'definition.format.md', 'readme.format.md'];
/** 実ファイルの除外一覧を読む（配列と各要素の文字列を確かめ、違えば投げる） */
function readRealTestExclude(): readonly string[] {
  const file = join(process.cwd(), TEST_EXCLUDE_AT);
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(data)) {
    throw new Error(`the test exclude is not an array: ${file}`);
  }
  const entries: string[] = [];
  for (const entry of data) {
    if (typeof entry !== 'string') {
      throw new Error(`the test exclude has a non-string entry: ${file}`);
    }
    entries.push(entry);
  }
  return entries;
}

const TEST_EXCLUDE_ENTRIES: readonly string[] = readRealTestExclude();

// テンプレートは実物の `rules/` から写す。形が変わったらこのテストが落ちる。
const SKELETON_WITHOUT_PRODUCT = [
  '# Definition format',
  '',
  '## Skeleton',
  '',
  '```md',
  '# DEFINITION',
  '',
  '### Who',
  '',
  '- <name>: x',
  '```',
  '',
].join('\n');

type Tree = { readonly root: string; readonly issueDir: string };
type RunOut = { readonly status: number; readonly output: string; readonly errors: string };
type Before = {
  readonly pkg: string;
  readonly config: string;
  readonly exclude: string | null;
  readonly targets: readonly string[];
};

function writePackageJson(root: string, scripts: Record<string, string>): void {
  writeJson(root, 'package.json', { name: 't', private: true, scripts });
}

function baseScripts(): Record<string, string> {
  return {
    test: 'vitest',
    'test:run': 'vitest run',
    'test:related': 'vitest related --run',
  };
}

function writeVitestConfig(root: string): void {
  writeFile(
    root,
    VITEST_CONFIG_AT,
    [
      "import { configDefaults, defineConfig } from 'vitest/config';",
      '',
      "const verbose = process.env.TEST_VERBOSE === '1';",
      '',
      "type Reporters = ['verbose'] | [['default', { summary: boolean }]];",
      '',
      'export default defineConfig({',
      '  test: {',
      '    exclude: [',
      '      ...configDefaults.exclude,',
      '      // product-ready: test-exclude start',
      '      // product-ready: test-exclude end',
      '    ],',
      "    reporters: (verbose ? ['verbose'] : [['default', { summary: false }]]) as Reporters,",
      '    passWithNoTests: true,',
      '  },',
      '});',
      '',
    ].join('\n'),
  );
}

function writeTestExclude(root: string, entries: readonly string[] = TEST_EXCLUDE_ENTRIES): void {
  writeJson(root, TEST_EXCLUDE_AT, entries);
}

function writeRules(root: string): void {
  for (const name of RULE_FILES) {
    writeFile(root, join('rules', name), readFileSync(join(RULES, name), 'utf8'));
  }
}

const SOURCE_HEADINGS: readonly string[] = ['Roadmap & Issue', 'Agent', 'Checks', 'Handover', 'CI'];

const SOURCE_PARAGRAPHS_EN: readonly string[] = [
  'Direction stays traceable.',
  'Work runs through a harness.',
  'Gates stay consistent.',
  'Moves stay explicit.',
  'Automation stays pending.',
];

const SOURCE_PARAGRAPHS_JA: readonly string[] = [
  '方向を記録に残す。',
  '作業を harness で進める。',
  '検査をそろえる。',
  '移動を明確にする。',
  '自動化を後で整える。',
];

function sourceReadme(paragraphs: readonly string[]): string {
  const body = SOURCE_HEADINGS.map(
    (heading, index) => `### ${heading}\n\n${paragraphs[index]}\n`,
  ).join('\n');
  return `# old\n\n## What is in it\n\n${body}`;
}

function brokenReadme(kind: 'no-section' | 'missing-paragraph' | 'one-heading'): string {
  if (kind === 'no-section') {
    return '# old\n\n## Getting started\n\nx\n';
  }
  if (kind === 'one-heading') {
    return `# old\n\n## What is in it\n\n### ${SOURCE_HEADINGS[0]}\n\n${SOURCE_PARAGRAPHS_EN[0]}\n`;
  }
  const body = SOURCE_HEADINGS.map((heading, index) => {
    if (index === 1) {
      return `### ${heading}\n`;
    }
    return `### ${heading}\n\n${SOURCE_PARAGRAPHS_EN[index]}\n`;
  }).join('\n');
  return `# old\n\n## What is in it\n\n${body}`;
}

function writeReplaceTargets(root: string): void {
  writeFile(
    root,
    'ROADMAP.md',
    '# Roadmap\n\n## 1.x.x\n\n| No | Ver | issue | priority | title |\n| --- | --- | --- | --- | --- |\n| 001 | 1.0.0 | | high | old |\n',
  );
  writeFile(
    root,
    'DEFINITION.md',
    '# DEFINITION\n\n## Product\n\nold name\n\n### What\n\nold what\n\n### Who\n\n- owner: x\n\n### Users can do\n\n- reader: x\n\n## Stack\n\n| a | b | c |\n',
  );
  writeFile(root, 'README.md', sourceReadme(SOURCE_PARAGRAPHS_EN));
  writeFile(root, 'README.ja.md', sourceReadme(SOURCE_PARAGRAPHS_JA));
  writeRules(root);
}

function readTargets(root: string): readonly string[] {
  return ['ROADMAP.md', 'DEFINITION.md', 'README.md', 'README.ja.md'].map((name) =>
    readFileSync(join(root, name), 'utf8'),
  );
}

function makeTree(): Tree {
  const names = makeIssueDirs();
  const root = fakeRoot();
  for (const name of names) {
    writeFile(root, join(ISSUE_DIR, name, '261130_01.md'));
  }
  writeFile(root, join(ISSUE_DIR, '_scripts', 'issue-management', 'index.ts'));
  writePackageJson(root, baseScripts());
  writeVitestConfig(root);
  writeTestExclude(root);
  writeReplaceTargets(root);
  return { root, issueDir: join(root, ISSUE_DIR, names[0]) };
}

function run(script: string, args: readonly string[], cwd: string): RunOut {
  const result = spawnSync('node', [script, ...args], { encoding: 'utf8', cwd });
  return { status: result.status ?? 1, output: result.stdout ?? '', errors: result.stderr ?? '' };
}

function runOnTree(
  args: readonly string[],
  setup?: (tree: Tree) => void,
): { tree: Tree; before: Before; result: RunOut } {
  const tree = makeTree();
  setup?.(tree);
  const before = snapshot(tree);
  const result = run(INDEX, args, tree.root);
  return { tree, before, result };
}

function readExclude(tree: Tree): string | null {
  const at = join(tree.root, TEST_EXCLUDE_AT);
  return existsSync(at) ? readFileSync(at, 'utf8') : null;
}

function snapshot(tree: Tree): Before {
  return {
    pkg: readFileSync(join(tree.root, 'package.json'), 'utf8'),
    config: readFileSync(join(tree.root, VITEST_CONFIG_AT), 'utf8'),
    exclude: readExclude(tree),
    targets: readTargets(tree.root),
  };
}

function expectUnchanged(tree: Tree, before: Before): void {
  expect(existsSync(tree.issueDir)).toBe(true);
  expect(existsSync(join(tree.root, ISSUE_DIR, '_scripts'))).toBe(true);
  expect(readFileSync(join(tree.root, 'package.json'), 'utf8')).toBe(before.pkg);
  expect(readFileSync(join(tree.root, VITEST_CONFIG_AT), 'utf8')).toBe(before.config);
  expect(readExclude(tree)).toBe(before.exclude);
  expect(readTargets(tree.root)).toEqual(before.targets);
}

describe('product-ready index', () => {
  it('(happy) --run → 目印の間に実ファイルと同じ件数が入りJSONが残る', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG]);
    const names = makeIssueDirs();
    expect(result.status).toBe(0);
    for (const name of names) {
      expect(existsSync(join(tree.root, ISSUE_DIR, name))).toBe(false);
    }
    expect(existsSync(join(tree.root, ISSUE_DIR, '_scripts'))).toBe(true);
    const beforeLines = before.config.split('\n');
    const start = beforeLines.findIndex((line) =>
      line.includes('product-ready: test-exclude start'),
    );
    const end = beforeLines.findIndex((line) => line.includes('product-ready: test-exclude end'));
    const expected = [
      ...beforeLines.slice(0, start + 1),
      ...TEST_EXCLUDE_ENTRIES.map((entry) => `      '${entry}',`),
      ...beforeLines.slice(end),
    ].join('\n');
    expect(readFileSync(join(tree.root, VITEST_CONFIG_AT), 'utf8')).toBe(expected);
    const kept = JSON.parse(readFileSync(join(tree.root, TEST_EXCLUDE_AT), 'utf8'));
    expect(kept).toEqual([...TEST_EXCLUDE_ENTRIES]);
  });

  it('(empty) 空配列の JSON で --run → 目印の間が空のまま終わる', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      writeTestExclude(t.root, []);
    });
    expect(result.status).toBe(0);
    expect(readFileSync(join(tree.root, VITEST_CONFIG_AT), 'utf8')).toBe(before.config);
    expect(JSON.parse(readFileSync(join(tree.root, TEST_EXCLUDE_AT), 'utf8'))).toEqual([]);
  });

  it('(error) JSONが壊れている → 1行でexit 1、ツリーは変わらない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      writeFile(t.root, TEST_EXCLUDE_AT, '{not json');
    });
    expect(result.status).toBe(1);
    expect(result.output).toBe('');
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expect(result.errors).toContain('the test exclude is not valid:');
    expectUnchanged(tree, before);
  });

  it('(happy) --run → ROADMAP.mdがrules/roadmap.mdのテンプレートに置き換わる', () => {
    const { tree, result } = runOnTree([RUN_FLAG]);
    expect(result.status).toBe(0);
    const roadmap = readFileSync(join(tree.root, 'ROADMAP.md'), 'utf8');
    expect(roadmap).not.toContain('old');
    const skeleton = blockUnder(readFileSync(join(RULES, 'roadmap.md'), 'utf8'), '## Skeleton');
    expect(roadmap).toBe(`${skeleton}\n`);
  });

  it('(happy) --run → DEFINITION.mdのProductとWhatだけが入れ替わる', () => {
    const { tree, result } = runOnTree([RUN_FLAG]);
    expect(result.status).toBe(0);
    const definition = readFileSync(join(tree.root, 'DEFINITION.md'), 'utf8');
    expect(definition).not.toContain('old name');
    expect(definition).not.toContain('old what');
    expect(definition).toContain('<プロダクトの名前>');
    expect(definition).toContain('<何であるか、何をするか。1 文>');
    expect(definition).toContain('- owner: x');
    expect(definition).toContain('## Stack');
    expect(definition).toContain('| a | b | c |');
    expect(definition).toContain('- reader: x');
  });

  it('(happy) --run → README.mdとREADME.ja.mdが1つのテンプレートに置き換わる', () => {
    const { tree, result } = runOnTree([RUN_FLAG]);
    expect(result.status).toBe(0);
    const readme = readFileSync(join(tree.root, 'README.md'), 'utf8');
    const readmeJa = readFileSync(join(tree.root, 'README.ja.md'), 'utf8');
    expect(readme).toContain('## What is in it');
    expect(readme).not.toContain('old');
    expect(readmeJa).toContain('## What is in it');
    expect(readmeJa).not.toContain('old');
    expect(readmeJa.split('\n')[0]).toBe(readme.split('\n')[0]);
  });

  it('(happy) --run → README.mdとREADME.ja.mdの## What is in itの下に### Productと### Defaultがこの順で並ぶ', () => {
    const { tree, result } = runOnTree([RUN_FLAG]);
    expect(result.status).toBe(0);
    for (const name of ['README.md', 'README.ja.md']) {
      const text = readFileSync(join(tree.root, name), 'utf8');
      const what = text.indexOf('## What is in it');
      const product = text.indexOf('### Product');
      const fallback = text.indexOf('### Default');
      expect(what).toBeGreaterThanOrEqual(0);
      expect(product).toBeGreaterThan(what);
      expect(fallback).toBeGreaterThan(product);
    }
  });

  it('(happy) --runなし → 表示だけでツリーは変わらない', () => {
    const { tree, before, result } = runOnTree([]);
    const names = makeIssueDirs();
    expect(result.status).toBe(0);
    expect(result.output).toContain(testExcludeLine(join(tree.root, TEST_EXCLUDE_AT)));
    expect(result.output).toContain(configLine(join(tree.root, VITEST_CONFIG_AT)));
    expect(result.output).toContain(countLine(ISSUES_LABEL, names.length));
    expect(result.output).toContain(countLine(REPLACE_LABEL, 4));
    expectUnchanged(tree, before);
  });

  it('(happy) --only issues付き--run → issuesだけ消える', () => {
    const { tree, result } = runOnTree([RUN_FLAG, ONLY_FLAG, ISSUES_LABEL]);
    const names = makeIssueDirs();
    expect(result.status).toBe(0);
    expect(result.output).toContain(countLine(ISSUES_LABEL, names.length));
    for (const name of names) {
      expect(existsSync(join(tree.root, ISSUE_DIR, name))).toBe(false);
    }
    expect(readFileSync(join(tree.root, 'ROADMAP.md'), 'utf8')).toContain('old');
  });

  it('(error) 一度 --run した後の同じツリーでもう一度 --run する → 終了コード 1、エラー 1 行のみ、README は変わらない', () => {
    const { tree } = runOnTree([RUN_FLAG]);
    const before = snapshot(tree);
    const second = run(INDEX, [RUN_FLAG], tree.root);
    expect(second.status).toBe(1);
    expect(second.errors).toContain('no paragraph under');
    expect(second.errors.trim().split('\n')).toHaveLength(1);
    expect(second.output).not.toContain('headings:');
    expect(readTargets(tree.root)).toEqual(before.targets);
  });

  it('(happy) issueのみのdry-run → headings行が出ない', () => {
    const { result } = runOnTree([ONLY_FLAG, ISSUES_LABEL]);
    expect(result.status).toBe(0);
    expect(result.output).not.toContain('headings:');
  });

  it('(error) --onlyに値が無い → exit 1', () => {
    const { tree, before, result } = runOnTree([ONLY_FLAG]);
    expect(result.status).toBe(1);
    expectUnchanged(tree, before);
  });

  it('(error) 未知の引数 → exit 1', () => {
    const unknown = '--bogus';
    const { tree, before, result } = runOnTree([unknown]);
    expect(result.status).toBe(1);
    expect(result.output).toBe('');
    expect(result.errors.trim()).toBe(`unknown argument: ${unknown}`);
    expectUnchanged(tree, before);
  });

  it('(empty) 差し替える対象が無い → no replace…を出してexit 0', () => {
    const root = fakeRoot();
    writePackageJson(root, baseScripts());
    writeVitestConfig(root);
    writeTestExclude(root);
    const result = run(INDEX, [RUN_FLAG], root);
    expect(result.status).toBe(0);
    expect(result.output).toContain('no replace to replace');
  });

  it('(error) テンプレートのファイルが無い → 1行のエラーでexit 1、ツリーは変わらない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      rmSync(join(t.root, 'rules/roadmap.md'));
    });
    expect(result.status).toBe(1);
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expectUnchanged(tree, before);
  });

  it('(error) テンプレートのブロックに## Productが無い → 1行のエラーでexit 1、ツリーは変わらない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      writeFile(t.root, join('rules', 'definition.format.md'), SKELETON_WITHOUT_PRODUCT);
    });
    expect(result.status).toBe(1);
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expectUnchanged(tree, before);
  });
});

describe('product-ready index exclude errors', () => {
  it('(error) 目印が無い config で --run → エラー1行で exit 1、issue は残る', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      writeFile(
        t.root,
        VITEST_CONFIG_AT,
        "import { configDefaults, defineConfig } from 'vitest/config';\nexport default defineConfig({ test: { exclude: [...configDefaults.exclude] } });\n",
      );
    });
    expect(result.status).toBe(1);
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expect(result.errors).toContain('no test exclude markers:');
    expectUnchanged(tree, before);
  });

  it('(error) JSON が無い → 1行で exit 1、ツリーは変わらない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      rmSync(join(t.root, TEST_EXCLUDE_AT));
    });
    expect(result.status).toBe(1);
    expect(result.output).toBe('');
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expect(result.errors).toContain('the test exclude is not valid:');
    expectUnchanged(tree, before);
  });

  it('(error) JSONが配列でない → 1行でexit 1', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) =>
      writeFile(t.root, TEST_EXCLUDE_AT, '{"exclude": []}\n'),
    );
    expect(result.status).toBe(1);
    expect(result.output).toBe('');
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expect(result.errors).toContain('the test exclude is not valid:');
    expectUnchanged(tree, before);
  });

  it('(error) JSONの要素が文字列でない → 1行でexit 1', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) =>
      writeFile(t.root, TEST_EXCLUDE_AT, '[".pi", 1]\n'),
    );
    expect(result.status).toBe(1);
    expect(result.output).toBe('');
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expect(result.errors).toContain('the test exclude is not valid:');
    expectUnchanged(tree, before);
  });
});
describe('product-ready defaults', () => {
  it('(happy) --run → README.mdの### Defaultの下に- <見出し名>: <説明>の5行が並ぶ', () => {
    const { tree, result } = runOnTree([RUN_FLAG]);
    expect(result.status).toBe(0);
    const lines = readFileSync(join(tree.root, 'README.md'), 'utf8').split('\n');
    const fallback = lines.findIndex((line) => line === '### Default');
    expect(fallback).toBeGreaterThanOrEqual(0);
    const rest = lines.slice(fallback + 1);
    const next = rest.findIndex((line) => line.startsWith('## '));
    const section = next === -1 ? rest : rest.slice(0, next);
    expect(section.filter((line) => line.startsWith('- '))).toEqual(
      SOURCE_HEADINGS.map((heading, index) => `- ${heading}: ${SOURCE_PARAGRAPHS_EN[index]}`),
    );
  });

  it('(happy) --run → 日本語のREADME.ja.mdでも同じ5行が並び見出し名は英語で説明文は日本語', () => {
    const { tree, result } = runOnTree([RUN_FLAG]);
    expect(result.status).toBe(0);
    const lines = readFileSync(join(tree.root, 'README.ja.md'), 'utf8').split('\n');
    const fallback = lines.findIndex((line) => line === '### Default');
    expect(fallback).toBeGreaterThanOrEqual(0);
    const rest = lines.slice(fallback + 1);
    const next = rest.findIndex((line) => line.startsWith('## '));
    const section = next === -1 ? rest : rest.slice(0, next);
    expect(section.filter((line) => line.startsWith('- '))).toEqual(
      SOURCE_HEADINGS.map((heading, index) => `- ${heading}: ${SOURCE_PARAGRAPHS_JA[index]}`),
    );
  });

  it('(error) ## What is in itを持たないREADMEで--run → 1行のエラーでexit 1、ツリーは変わらない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      writeFile(t.root, 'README.md', brokenReadme('no-section'));
    });
    expect(result.status).toBe(1);
    expect(result.output).toBe('');
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expectUnchanged(tree, before);
  });

  it('(error) ###の直後に段落がないREADMEで--run → 1行のエラーでexit 1、ツリーは変わらない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      writeFile(t.root, 'README.md', brokenReadme('missing-paragraph'));
    });
    expect(result.status).toBe(1);
    expect(result.output).toBe('');
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expectUnchanged(tree, before);
  });

  it('(error) ###が1つだけのREADMEで--run → 1行のエラーでexit 1、ツリーは変わらない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      writeFile(t.root, 'README.md', brokenReadme('one-heading'));
    });
    expect(result.status).toBe(1);
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expectUnchanged(tree, before);
  });

  it('(happy) --runなしの表示 → headings:<見出しの並び>の行が出る', () => {
    const { result } = runOnTree([]);
    expect(result.status).toBe(0);
    expect(result.output).toContain(`headings: ${SOURCE_HEADINGS.join(', ')}`);
  });
});

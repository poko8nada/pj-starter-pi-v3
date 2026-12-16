/**
 * `scripts/product-ready/` の入口 `index.mjs` を子プロセスで呼び、差し替えとモードの切り替えを通しで試す。
 *
 * ツリーは `fakeRoot()` で作る。`index.mjs` は import すると底の 1 行がそのまま走るので、ここでは読まない。
 * `plan` と `skeletonFor` の単体は `targets.test.ts` で試す。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ONLY_FLAG,
  RUN_FLAG,
  countLine,
  fakeRoot,
  writeFile,
  writeJson,
} from '../../test/scripts.fixture.ts';
import { configLine, makeIssueDirs } from './product-ready.fixture.ts';

// 入口は子プロセスで直に呼ぶ。`.mjs` を import すると底の 1 行がそのまま走るので、ここでは読まない。

const INDEX = join(process.cwd(), 'scripts', 'product-ready', 'index.mjs');
const RULES = join(process.cwd(), 'rules');
const VITEST_CONFIG_AT = 'vitest.config.ts';
const HARNESS_CONFIG_AT = 'harness.config.ts';
const ISSUE_DIR = 'issue';
const ISSUES_LABEL = 'issues';
const REPLACE_LABEL = 'replace';
const RULE_FILES = ['roadmap.md', 'definition.format.md', 'readme.format.md'];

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
/** 差し替え対象の 4 文書の、実行前の中身 */
type Targets = {
  readonly roadmap: string;
  readonly definition: string;
  readonly readme: string;
  readonly readmeJa: string;
};

type Before = {
  readonly pkg: string;
  readonly harness: string;
  readonly vitest: string;
  readonly targets: Targets;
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

/** harness と pi の project を持つ、テスト用の Vitest 設定 */
const VITEST_CONFIG_WITH_PROJECTS = [
  "import { configDefaults, defineConfig } from 'vitest/config';",
  '',
  "const PI = '.pi';",
  "const HARNESS_TESTS = ['scripts/**/*.test.ts', 'issue/_scripts/**/*.test.ts'];",
  '',
  'export default defineConfig({',
  '  test: {',
  '    projects: [',
  '      {',
  '        extends: true,',
  '        test: {',
  "          name: 'root',",
  '          exclude: [...configDefaults.exclude, `${PI}/**`, ...HARNESS_TESTS],',
  '        },',
  '      },',
  '      {',
  '        test: {',
  "          name: 'harness',",
  '          include: HARNESS_TESTS,',
  '        },',
  '      },',
  "      { test: { name: 'pi', root: PI } },",
  '    ],',
  '  },',
  '});',
  '',
].join('\n');

/** テスト用の既定のハーネス範囲と同期設定 */
const DEFAULT_HARNESS = "{ dirs: ['.pi'], files: ['lib/git-env.mjs'] }";
const DEFAULT_SYNC = "{ starter: '~/starter', copy: ['.pi'], push: ['.pi'] }";

/** テスト用の共通設定の全文 */
function harnessConfigText(
  mode: 'starter' | 'product',
  harness = DEFAULT_HARNESS,
  sync = DEFAULT_SYNC,
): string {
  return [
    'export default {',
    `  mode: '${mode}',`,
    `  harness: ${harness},`,
    `  sync: ${sync},`,
    '};',
    '',
  ].join('\n');
}

function writeHarnessConfig(root: string, mode: 'starter' | 'product' = 'starter'): void {
  writeFile(root, HARNESS_CONFIG_AT, harnessConfigText(mode));
}

function writeVitestConfig(root: string): void {
  writeFile(root, VITEST_CONFIG_AT, VITEST_CONFIG_WITH_PROJECTS);
}

/** `## Skeleton` の本文として用意した、既知の内容 */
const KNOWN_ROADMAP = ['# Roadmap', '', '| No | Ver | issue | priority | title |'].join('\n');

/** `## Skeleton` の前に別の見出しとコードブロックを置いたテンプレート */
function roadmapTemplateWithOtherBlock(): string {
  return [
    '# Roadmap format',
    '',
    '## Notes',
    '',
    '```md',
    'this block is not the skeleton',
    '```',
    '',
    '## Skeleton',
    '',
    '```md',
    KNOWN_ROADMAP,
    '```',
    '',
  ].join('\n');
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

function readTargets(root: string): Targets {
  return {
    roadmap: readFileSync(join(root, 'ROADMAP.md'), 'utf8'),
    definition: readFileSync(join(root, 'DEFINITION.md'), 'utf8'),
    readme: readFileSync(join(root, 'README.md'), 'utf8'),
    readmeJa: readFileSync(join(root, 'README.ja.md'), 'utf8'),
  };
}

function makeTree(): Tree {
  const names = makeIssueDirs();
  const [first] = names;
  if (first === undefined) {
    throw new Error('the fixture has no issue directory');
  }
  const root = fakeRoot();
  for (const name of names) {
    writeFile(root, join(ISSUE_DIR, name, '261130_01.md'));
  }
  writeFile(root, join(ISSUE_DIR, '_scripts', 'issue-management', 'index.ts'));
  writePackageJson(root, baseScripts());
  writeHarnessConfig(root);
  writeVitestConfig(root);
  writeReplaceTargets(root);
  return { root, issueDir: join(root, ISSUE_DIR, first) };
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

function snapshot(tree: Tree): Before {
  return {
    pkg: readFileSync(join(tree.root, 'package.json'), 'utf8'),
    harness: readFileSync(join(tree.root, HARNESS_CONFIG_AT), 'utf8'),
    vitest: readFileSync(join(tree.root, VITEST_CONFIG_AT), 'utf8'),
    targets: readTargets(tree.root),
  };
}

function expectUnchanged(tree: Tree, before: Before): void {
  expect(existsSync(tree.issueDir)).toBe(true);
  expect(existsSync(join(tree.root, ISSUE_DIR, '_scripts'))).toBe(true);
  expect(readFileSync(join(tree.root, 'package.json'), 'utf8')).toBe(before.pkg);
  expect(readFileSync(join(tree.root, HARNESS_CONFIG_AT), 'utf8')).toBe(before.harness);
  expect(readFileSync(join(tree.root, VITEST_CONFIG_AT), 'utf8')).toBe(before.vitest);
  expect(readTargets(tree.root)).toEqual(before.targets);
}

describe('product-ready index', () => {
  it('(happy) starter の既定設定で --run → モードだけが product になり、vitest 設定は編集しない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG]);
    const names = makeIssueDirs();
    expect(result.status).toBe(0);
    for (const name of names) {
      expect(existsSync(join(tree.root, ISSUE_DIR, name))).toBe(false);
    }
    expect(existsSync(join(tree.root, ISSUE_DIR, '_scripts'))).toBe(true);
    expect(readFileSync(join(tree.root, HARNESS_CONFIG_AT), 'utf8')).toBe(
      before.harness.replace("mode: 'starter'", "mode: 'product'"),
    );
    expect(readFileSync(join(tree.root, VITEST_CONFIG_AT), 'utf8')).toBe(before.vitest);
  });

  it('(happy) 別の見出しにもコードブロックがある → 指定した本文だけに差し替える', () => {
    const { tree, result } = runOnTree([RUN_FLAG], (t) => {
      writeFile(t.root, join('rules', 'roadmap.md'), roadmapTemplateWithOtherBlock());
    });
    expect(result.status).toBe(0);
    expect(readFileSync(join(tree.root, 'ROADMAP.md'), 'utf8')).toBe(`${KNOWN_ROADMAP}\n`);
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
    expect(result.output).toContain('product:ready — dry run. Add --run to apply.');
    expect(result.output).toContain('mode: starter → product');
    expect(result.output).toContain(configLine(join(tree.root, HARNESS_CONFIG_AT)));
    expect(result.output).toContain(countLine(ISSUES_LABEL, names.length));
    expect(result.output).toContain(countLine(REPLACE_LABEL, 4));
    expectUnchanged(tree, before);
  });

  it('(happy) issue の初期化を指定 → 管理用スクリプトを残して対象のディレクトリを削除する', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG, ONLY_FLAG, ISSUES_LABEL]);
    const names = makeIssueDirs();
    expect(result.status).toBe(0);
    expect(result.output).toContain(countLine(ISSUES_LABEL, names.length));
    for (const name of names) {
      expect(existsSync(join(tree.root, ISSUE_DIR, name))).toBe(false);
    }
    expect(existsSync(join(tree.root, ISSUE_DIR, '_scripts', 'issue-management', 'index.ts'))).toBe(
      true,
    );
    expect(readFileSync(join(tree.root, 'ROADMAP.md'), 'utf8')).toBe(before.targets.roadmap);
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

  it('(error) 書き込みを指定しても未知の引数がある → 初期化を始めずにエラーを返す', () => {
    const unknown = '--bogus';
    const { tree, before, result } = runOnTree([RUN_FLAG, unknown]);
    expect(result.status).toBe(1);
    expect(result.output).toBe('');
    expect(result.errors.trim()).toBe(`unknown argument: ${unknown}`);
    expectUnchanged(tree, before);
  });

  it('(empty) 差し替える対象が無い → no replace…を出してexit 0', () => {
    const root = fakeRoot();
    writePackageJson(root, baseScripts());
    writeHarnessConfig(root);
    writeVitestConfig(root);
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

describe('product-ready mode', () => {
  const CUSTOM_HARNESS = "  harness: { dirs: ['.pi', 'src/harness'], files: ['src/harness.ts'] },";
  const CUSTOM_SYNC =
    "  sync: { starter: '~/custom-starter', copy: ['src/harness'], push: ['src/harness'] },";

  it('(happy) starter で独自の検査範囲と同期設定を指定している → 検査範囲と同期設定を保ったままモードだけが product に変わる', () => {
    const custom = [
      'export default {',
      "  mode: 'starter',",
      CUSTOM_HARNESS,
      CUSTOM_SYNC,
      '};',
      '',
    ].join('\n');
    const { tree, result } = runOnTree([RUN_FLAG], (t) => {
      writeFile(t.root, HARNESS_CONFIG_AT, custom);
    });
    expect(result.status).toBe(0);
    const text = readFileSync(join(tree.root, HARNESS_CONFIG_AT), 'utf8');
    expect(text).toBe(custom.replace("mode: 'starter'", "mode: 'product'"));
    expect(text).toContain(CUSTOM_HARNESS);
    expect(text).toContain(CUSTOM_SYNC);
  });

  it('(error) モードを切り替えられない設定で初期化対象がある → Issue と文書を初期化する前に停止する', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      writeFile(t.root, HARNESS_CONFIG_AT, harnessConfigText('product'));
    });
    expect(result.status).toBe(1);
    expect(result.errors.trim().split('\n')).toHaveLength(1);
    expect(result.errors).toContain('cannot switch the mode:');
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

  it('(happy) --runなしの表示 → `headings: README headings to fill:` の行が出る', () => {
    const { result } = runOnTree([]);
    expect(result.status).toBe(0);
    expect(result.output).toContain(
      `headings: README headings to fill: ${SOURCE_HEADINGS.join(', ')}`,
    );
  });
});

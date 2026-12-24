/**
 * `scripts/product-ready/` の入口 `index.mjs` を子プロセスで呼び、差し替えとモードの切り替えを通しで試す。
 *
 * ツリーは `fakeRoot()` で作る。`index.mjs` は import すると底の 1 行がそのまま走るので、ここでは読まない。
 * `plan` と `skeletonFor` の単体は `targets.test.ts` で試す。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { configPath } from '../../harness.config.ts';
import { fakeRoot, writeFile, writeJson } from '../../tooling/test-support/file-tree.fixture.ts';
import {
  harnessConfigText,
  writeHarnessConfig,
} from '../../tooling/test-support/harness-config.fixture.ts';
import { ONLY_FLAG, RUN_FLAG, configLine, countLine } from './product-ready.fixture.ts';

// 入口は子プロセスで直に呼ぶ。`.mjs` を import すると底の 1 行がそのまま走るので、ここでは読まない。

const INDEX = join(process.cwd(), 'scripts', 'product-ready', 'index.mjs');
const RULES = join(process.cwd(), 'rules');
const VITEST_CONFIG_AT = 'vitest.config.ts';
const RECORDS_DIR = 'issue/records';
const ISSUES_LABEL = 'issues';
const REPLACE_LABEL = 'replace';
const ISSUES_LINE = 'issues: the whole issue records will be removed.';
// テンプレートは実物の `rules/` から写す。形が変わったらこのテストが落ちる。
const RULE_FILES = ['roadmap.md', 'readme.format.md'];
type Tree = { readonly root: string };
type RunOut = { readonly status: number; readonly output: string; readonly errors: string };
/** 差し替える 3 文書と、変更しない定義書の内容 */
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
  readonly recordsTree: Readonly<Record<string, string>>;
  readonly management: string;
  readonly mutationCheck: string;
  readonly custom: string;
};

/** ファイルがあれば中身、無ければ空文字を返す */
function readOrEmpty(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

/** ディレクトリ配下のファイル内容とディレクトリを相対パスで返す */
function snapTree(dir: string): Readonly<Record<string, string>> {
  if (!existsSync(dir)) return {};
  const out: Record<string, string> = {};
  const walk = (current: string, prefix: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        out[`${rel}/`] = '<dir>';
        walk(full, rel);
      } else if (entry.isFile()) {
        out[rel] = readFileSync(full, 'utf8');
      }
    }
  };
  walk(dir, '');
  return out;
}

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
  "const HARNESS_TESTS = ['scripts/**/*.test.ts', 'issue/management/**/*.test.ts'];",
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
    '# DEFINITION\n\n## Product\n\n### What\n\n記入済み\n\n## Development\n\n開発環境\n',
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
  const root = fakeRoot();
  const records = [
    ['01not_yet', '261130_CIM_01'],
    ['10wip', '261130_CIM_02'],
    ['20in_review', '261130_CIM_03'],
    ['30done', '261130_CIM_04'],
    ['40pending', '261130_CIM_05'],
    ['99archive', '261130_CIM_06'],
  ] as const;
  for (const [state, name] of records) {
    writeFile(root, join(RECORDS_DIR, state, `${name}.md`), '記録の本文\n');
  }
  mkdirSync(join(root, RECORDS_DIR, 'empty'), { recursive: true });
  writeFile(root, join(RECORDS_DIR, 'note.txt'), 'issue 以外のファイル\n');
  writeFile(root, join('issue', 'management', 'index.ts'), 'export {};\n');
  writeFile(root, join('issue', 'mutation-check', 'index.ts'), 'export {};\n');
  writeFile(root, 'custom.txt', '記録領域の外の独自ファイル\n');
  writePackageJson(root, baseScripts());
  writeHarnessConfig(root);
  writeVitestConfig(root);
  writeReplaceTargets(root);
  return { root };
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
    harness: readFileSync(configPath(tree.root), 'utf8'),
    vitest: readFileSync(join(tree.root, VITEST_CONFIG_AT), 'utf8'),
    targets: readTargets(tree.root),
    recordsTree: snapTree(join(tree.root, RECORDS_DIR)),
    management: readOrEmpty(join(tree.root, 'issue', 'management', 'index.ts')),
    mutationCheck: readOrEmpty(join(tree.root, 'issue', 'mutation-check', 'index.ts')),
    custom: readOrEmpty(join(tree.root, 'custom.txt')),
  };
}

function expectUnchanged(tree: Tree, before: Before): void {
  expect(snapTree(join(tree.root, RECORDS_DIR))).toEqual(before.recordsTree);
  expect(readOrEmpty(join(tree.root, 'issue', 'management', 'index.ts'))).toBe(before.management);
  expect(readOrEmpty(join(tree.root, 'issue', 'mutation-check', 'index.ts'))).toBe(
    before.mutationCheck,
  );
  expect(readOrEmpty(join(tree.root, 'custom.txt'))).toBe(before.custom);
  expect(readFileSync(join(tree.root, 'package.json'), 'utf8')).toBe(before.pkg);
  expect(readFileSync(configPath(tree.root), 'utf8')).toBe(before.harness);
  expect(readFileSync(join(tree.root, VITEST_CONFIG_AT), 'utf8')).toBe(before.vitest);
  expect(readTargets(tree.root)).toEqual(before.targets);
}

describe('product-ready index', () => {
  it('(happy) starter の既定設定で --run → モードだけが product になり、vitest 設定は編集しない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG]);
    expect(result.status).toBe(0);
    expect(existsSync(join(tree.root, RECORDS_DIR))).toBe(false);
    expect(existsSync(join(tree.root, 'issue', 'management', 'index.ts'))).toBe(true);
    expect(existsSync(join(tree.root, 'issue', 'mutation-check', 'index.ts'))).toBe(true);
    expect(readFileSync(configPath(tree.root), 'utf8')).toBe(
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

  it('(happy) --run → 定義書のテンプレートがなくても記入済みの DEFINITION.md をそのまま残す', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG]);
    expect(result.status).toBe(0);
    expect(readTargets(tree.root).definition).toBe(before.targets.definition);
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
    expect(result.status).toBe(0);
    expect(result.output).toContain('product:ready — dry run. Add --run to apply.');
    expect(result.output).toContain('mode: starter → product');
    expect(result.output).toContain(configLine(configPath(tree.root)));
    expect(result.output).toContain(ISSUES_LINE);
    expect(result.output).not.toContain('01not_yet');
    expect(result.output).not.toContain('10wip');
    expect(result.output).toContain(countLine(REPLACE_LABEL, 3));
    expect(result.output).not.toContain('DEFINITION.md');
    expectUnchanged(tree, before);
  });

  it('(happy) issue の初期化を指定 → 記録専用領域全体を削除し、管理・変異検査の実装と外のファイルは変えない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG, ONLY_FLAG, ISSUES_LABEL]);
    expect(result.status).toBe(0);
    expect(result.output).toContain(ISSUES_LINE);
    expect(existsSync(join(tree.root, RECORDS_DIR))).toBe(false);
    expect(readFileSync(join(tree.root, 'issue', 'management', 'index.ts'), 'utf8')).toBe(
      before.management,
    );
    expect(readFileSync(join(tree.root, 'issue', 'mutation-check', 'index.ts'), 'utf8')).toBe(
      before.mutationCheck,
    );
    expect(readFileSync(join(tree.root, 'custom.txt'), 'utf8')).toBe(before.custom);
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

  it('(happy) issueのみのdry-run → 文書の差し替えを含めず記録全体の削除予定だけを示す', () => {
    const { result } = runOnTree([ONLY_FLAG, ISSUES_LABEL]);
    expect(result.status).toBe(0);
    expect(result.output).toContain(ISSUES_LINE);
    expect(result.output).not.toContain('replace (');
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

  it('(happy) --only replace → 文書を差し替えても DEFINITION.md と既存の記録には触れない', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG, ONLY_FLAG, REPLACE_LABEL]);
    expect(result.status).toBe(0);
    const after = readTargets(tree.root);
    expect(after.definition).toBe(before.targets.definition);
    expect(after.roadmap).not.toBe(before.targets.roadmap);
    expect(after.readme).not.toBe(before.targets.readme);
    expect(after.readmeJa).not.toBe(before.targets.readmeJa);
    expect(snapTree(join(tree.root, RECORDS_DIR))).toEqual(before.recordsTree);
  });
});

describe('product-ready mode', () => {
  const CUSTOM = {
    harness: { dirs: ['.pi', 'src/harness'], files: ['src/harness.ts'] },
    sync: { starter: '~/custom-starter', copy: ['src/harness'], push: ['src/harness'] },
  } as const;

  it('(happy) starter で独自の検査範囲と同期設定を指定している → 検査範囲と同期設定を保ったままモードだけが product に変わる', () => {
    const custom = harnessConfigText(CUSTOM);
    const { tree, result } = runOnTree([RUN_FLAG], (t) => {
      writeHarnessConfig(t.root, custom);
    });
    expect(result.status).toBe(0);
    const text = readFileSync(configPath(tree.root), 'utf8');
    expect(text).toBe(harnessConfigText({ ...CUSTOM, mode: 'product' }));
  });
  it('(error) モードを切り替えられない設定で初期化対象がある → Issue と文書を初期化する前に停止する', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG], (t) => {
      writeHarnessConfig(t.root, harnessConfigText({ mode: 'product' }));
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

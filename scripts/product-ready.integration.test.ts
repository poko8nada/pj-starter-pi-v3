/**
 * `scripts/product-ready/` の Integration テスト。
 *
 * `targets.mjs` の `plan`、`skeletonFor`、`remove` と `index.mjs` の振る舞いを試す。
 *
 * ツリーは `tempDir()` / `fakeRoot()` で作る。`index.mjs` は子プロセスで直に呼ぶ
 * （`.mjs` を import すると底の 1 行がそのまま走るので、ここでは読まない）。
 * テンプレートは `x\n` の中身で置く。共有の `fakeRoot`、`writeFile`、`writeJson` は
 * `test/scripts.fixture.ts` から取る。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
} from '../test/scripts.fixture.ts';
import { tempDir } from '../test/temp-dir.ts';
import { plan, remove, skeletonFor } from './product-ready/targets.mjs';

function writeAt(root: string, rel: string): void {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, 'x\n');
}

function makeCycleNames(): readonly string[] {
  return ['001-a', '002-b'];
}

function cycleAt(name: string): string {
  return join('cycles', name);
}

describe('plan', () => {
  it('(happy) cyclesに2件とREADMEがある → 2件を集めREADMEは入れない', () => {
    const names = makeCycleNames();
    const root = tempDir();
    for (const name of names) {
      mkdirSync(join(root, cycleAt(name)), { recursive: true });
    }
    writeAt(root, join('cycles', 'README.md'));
    const found = plan(root);
    expect(found).toHaveLength(names.length);
    for (const name of names) {
      const at = cycleAt(name);
      expect(found).toContainEqual({ action: 'remove', label: 'cycles', at, path: join(root, at) });
    }
  });

  it("(happy) plan(root, 'cycles') → cyclesの行だけ", () => {
    const only = 'cycles';
    const name = '001-a';
    const root = tempDir();
    mkdirSync(join(root, cycleAt(name)), { recursive: true });
    const at = cycleAt(name);
    expect(plan(root, only)).toEqual([{ action: 'remove', label: only, at, path: join(root, at) }]);
  });

  it("(empty) plan(root, 'harness')（知らないlabel） → []", () => {
    const unknown = 'harness';
    const root = tempDir();
    mkdirSync(join(root, cycleAt('001-a')), { recursive: true });
    expect(plan(root, unknown)).toEqual([]);
  });

  it('(empty) 何も無いroot → []', () => {
    const root = tempDir();
    expect(plan(root)).toEqual([]);
  });

  it('(boundary) atの昇順（作った順が逆でも） → planが昇順で返す', () => {
    const names = ['b', 'a'];
    const root = tempDir();
    for (const name of names) {
      mkdirSync(join(root, cycleAt(name)), { recursive: true });
    }
    const found = plan(root);
    const sorted = [...names].toSorted();
    expect(found).toEqual(
      sorted.map((name) => {
        const at = cycleAt(name);
        return { action: 'remove', label: 'cycles', at, path: join(root, at) };
      }),
    );
  });
});

describe('replace', () => {
  it('(happy) ROADMAP.mdがある → 差し替える1行とそのテンプレート', () => {
    const root = tempDir();
    writeAt(root, 'ROADMAP.md');
    writeAt(root, 'rules/roadmap.md');
    const found = plan(root);
    expect(found).toEqual([
      { action: 'replace', label: 'replace', at: 'ROADMAP.md', path: join(root, 'ROADMAP.md') },
    ]);
    expect(skeletonFor(root, 'ROADMAP.md')).toEqual({
      file: 'rules/roadmap.md',
      heading: '## Skeleton',
      part: { kind: 'whole' },
    });
  });

  it('(happy) DEFINITION.mdがある → 見出しで差し替える', () => {
    const root = tempDir();
    writeAt(root, 'DEFINITION.md');
    writeAt(root, 'rules/definition.format.md');
    expect(skeletonFor(root, 'DEFINITION.md')).toEqual({
      file: 'rules/definition.format.md',
      heading: '## Skeleton',
      part: { kind: 'sections', headings: ['## Product', '### What'] },
    });
  });

  it("(happy) plan(root, 'replace') → 差し替える行だけ", () => {
    const root = tempDir();
    mkdirSync(join(root, cycleAt('001-a')), { recursive: true });
    writeAt(root, 'ROADMAP.md');
    const found = plan(root, 'replace');
    expect(found.map((entry) => entry.at)).toEqual(['ROADMAP.md']);
  });

  it('(empty) ROADMAP.mdが無い → 差し替える行を返さない', () => {
    const root = tempDir();
    writeAt(root, 'rules/roadmap.md');
    expect(plan(root, 'replace')).toEqual([]);
  });

  it('(error) テンプレートのファイルが無い → そのパスを入れて投げる', () => {
    const root = tempDir();
    writeAt(root, 'ROADMAP.md');
    expect(() => skeletonFor(root, 'ROADMAP.md')).toThrow(/rules\/roadmap\.md/);
  });
});

describe('remove', () => {
  it('(happy) 消したatを返す → 2回目は[]', () => {
    const root = tempDir();
    mkdirSync(join(root, cycleAt('001-a')), { recursive: true });
    const removing = plan(root).filter((entry) => entry.action === 'remove');
    expect(remove(removing)).toEqual(removing.map((entry) => entry.at));
    expect(plan(root)).toEqual([]);
    expect(remove(removing)).toEqual([]);
  });
});

// 入口は子プロセスで直に呼ぶ。`.mjs` を import すると底の 1 行がそのまま走るので、ここでは読まない。

const INDEX = join(process.cwd(), 'scripts', 'product-ready', 'index.mjs');
const RULES = join(process.cwd(), 'rules');
const VITEST_CONFIG_AT = 'vitest.config.ts';
const TEST_EXCLUDE_AT = join('scripts', 'product-ready', 'test-exclude.json');
const CYCLES_LABEL = 'cycles';
const REPLACE_LABEL = 'replace';
const RULE_FILES = ['roadmap.md', 'definition.format.md', 'readme.format.md'];
const TEST_EXCLUDE_ENTRIES: readonly string[] = [
  'scripts/harness-sync',
  '.pi',
  'scripts/checks',
  'scripts/product-ready',
  'test/temp-dir.ts',
  'test/settings.fixture.ts',
  'test/scripts.fixture.ts',
];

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

type Tree = { readonly root: string; readonly cycleA: string };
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

const SOURCE_HEADINGS: readonly string[] = ['Roadmap & Cycle', 'Agent', 'Checks', 'Handover', 'CI'];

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
    '# Roadmap\n\n## 1.x.x\n\n| No | Ver | cycles | priority | title |\n| --- | --- | --- | --- | --- |\n| 001 | 1.0.0 | | high | old |\n',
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
  const names = makeCycleNames();
  const root = fakeRoot();
  for (const name of names) {
    writeFile(root, join(CYCLES_LABEL, name, 'note.txt'));
  }
  writePackageJson(root, baseScripts());
  writeVitestConfig(root);
  writeTestExclude(root);
  writeReplaceTargets(root);
  return { root, cycleA: join(root, CYCLES_LABEL, names[0]) };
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
  expect(existsSync(tree.cycleA)).toBe(true);
  expect(readFileSync(join(tree.root, 'package.json'), 'utf8')).toBe(before.pkg);
  expect(readFileSync(join(tree.root, VITEST_CONFIG_AT), 'utf8')).toBe(before.config);
  expect(readExclude(tree)).toBe(before.exclude);
  expect(readTargets(tree.root)).toEqual(before.targets);
}

describe('product-ready index', () => {
  it('(happy) --run → 目印の間に7件が入りJSONが残る', () => {
    const { tree, before, result } = runOnTree([RUN_FLAG]);
    const names = makeCycleNames();
    expect(result.status).toBe(0);
    for (const name of names) {
      expect(existsSync(join(tree.root, CYCLES_LABEL, name))).toBe(false);
    }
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
    expect(roadmap).toContain('## 0.9.x (.5 or more)');
    expect(roadmap).toContain('<何をするか。1 行>');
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
    const names = makeCycleNames();
    expect(result.status).toBe(0);
    expect(result.output).toContain(testExcludeLine(join(tree.root, TEST_EXCLUDE_AT)));
    expect(result.output).toContain(configLine(join(tree.root, VITEST_CONFIG_AT)));
    expect(result.output).toContain(countLine(CYCLES_LABEL, names.length));
    expect(result.output).toContain(countLine(REPLACE_LABEL, 4));
    expectUnchanged(tree, before);
  });

  it('(happy) --only cycles付き--run → cyclesだけ消える', () => {
    const { tree, result } = runOnTree([RUN_FLAG, ONLY_FLAG, CYCLES_LABEL]);
    const names = makeCycleNames();
    expect(result.status).toBe(0);
    expect(result.output).toContain(countLine(CYCLES_LABEL, names.length));
    for (const name of names) {
      expect(existsSync(join(tree.root, CYCLES_LABEL, name))).toBe(false);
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

  it('(happy) 1回目の--run → 表示の`headings:`行と`### Default`の下の箇条書きの見出しが同じ順で並ぶ', () => {
    const { tree, result } = runOnTree([RUN_FLAG]);
    expect(result.status).toBe(0);
    const line = result.output.split('\n').find((entry) => entry.startsWith('headings: '));
    expect(line).toBeDefined();
    if (line === undefined) return;
    const shown = line.slice('headings: '.length).split(', ');
    const text = readFileSync(join(tree.root, 'README.md'), 'utf8');
    const defaultAt = text.indexOf('### Default');
    expect(defaultAt).toBeGreaterThanOrEqual(0);
    const bullets = text
      .slice(defaultAt)
      .split('\n')
      .filter((entry) => entry.startsWith('- '))
      .map((entry) => entry.slice(2).split(': ')[0]);
    expect(shown).toEqual(bullets);
  });

  it('(empty) `--only cycles` の dry-run → 差し替えの仕事が無いので`headings:` 行が出ない', () => {
    const { result } = runOnTree([ONLY_FLAG, CYCLES_LABEL]);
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

  it('(empty) 差し替える対象が1つも無い → 何も書かずにexit 0で終わる', () => {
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
  it('(error) 目印が無い config で --run → エラー1行で exit 1、cycles は残る', () => {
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

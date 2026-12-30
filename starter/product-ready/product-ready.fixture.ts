/**
 * `starter/product-ready/` のテストで使う、移行前の設定・テンプレート・文書と一時プロジェクトの材料。
 *
 * 何をするか
 * - `VITEST_CONFIG_TEXT` と `MUTATOR_CONFIG_TEXT` は初期提供時の設定全文を返す。
 * - `makeProject` は移行前のプロジェクトを一時ディレクトリに作り、そのルートを返す。
 * - `copyRepoDir` はリポジトリのディレクトリを一時プロジェクトへ写す。
 *
 * 何をしないか
 * - 書き込みは一時プロジェクトのルートの下だけに行う。
 * - `file-tree.fixture.ts` を読み込み、その先の `temp-dir.fixture.ts` が `vitest` の
 *   `afterEach` を使うため、テストの外で読むと読み込みの時点で拒否される。hang はしない。
 */
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fakeRoot, writeFile } from '../../tooling/test-support/file-tree.fixture.ts';

/** 実行するフラグ */
export const RUN_FLAG = '--run';

/** 初期化対象を絞るフラグ */
export const ONLY_FLAG = '--only';

/** `--only=<value>` の形を作る */
export function onlyEquals(value: string): string {
  return `${ONLY_FLAG}=${value}`;
}

/** 移行許可ファイルのルートからの相対パス */
export const STARTER_AT = 'starter/product-ready/.starter';

/** 記録専用領域のルートからの相対パス */
export const RECORDS_DIR = 'issue/records';

/** 初期提供時の Vitest 設定の全文 */
export const VITEST_CONFIG_TEXT = `import { configDefaults, defineConfig } from 'vitest/config';

const verbose = process.env.TEST_VERBOSE === '1';

/** root の実行から除く開発基盤の範囲 */
const HARNESS_EXCLUDES = [
  '.pi/**',
  'tooling/**',
  'starter/**',
  'issue/management/**',
  'issue/mutation-check/**',
];

// product-ready: 開発基盤テスト 開始
/** 開発基盤のテスト。\`.pi\` は独立した pi project が走らせる */
const HARNESS_TESTS = [
  'tooling/**/*.test.ts',
  'starter/**/*.test.ts',
  'issue/management/**/*.test.ts',
  'issue/mutation-check/**/*.test.ts',
];
// product-ready: 開発基盤テスト 終了

export default defineConfig({
  test: {
    sequence: {
      shuffle: true,
    },
    restoreMocks: true, // vi.spyOn を各テスト前に元へ戻す
    unstubGlobals: true, // vi.stubGlobal を各テスト後に戻す
    unstubEnvs: true, // vi.stubEnv を各テスト後に戻す
    // テストが 0 件であることだけでは失敗しない。
    passWithNoTests: true,
    reporters: verbose ? ['verbose'] : [['default', { summary: false }]],
    projects: [
      {
        extends: true,
        test: {
          name: 'root',
          exclude: [...configDefaults.exclude, ...HARNESS_EXCLUDES],
        },
      },
      // product-ready: 開発基盤プロジェクト 開始
      { test: { name: 'harness', include: HARNESS_TESTS } },
      { test: { name: 'pi', root: '.pi' } },
      // product-ready: 開発基盤プロジェクト 終了
    ],
  },
});
`;

/** 初期提供時の Mutator 設定の全文 */
export const MUTATOR_CONFIG_TEXT = `/**
 * 変異を加える対象。リポジトリのルートから見た glob で書く。
 *
 * 対象は配置で決めず、ソースの拡張子で広く取る。プロダクトが \`src/\` 以外（\`app/\` など）に
 * ソースを置いても、この設定を変えずに手動実行できる。外すのは、変異させても意味がないものと、
 * 移行時に加える開発基盤の範囲だけ。
 */
import { defineConfig } from '@mizchi/mutator';

// Node の ** は隠しディレクトリに入らない。対象と除外の両方に .pi を含める。
function withPi(patterns: readonly string[]): string[] {
  return patterns.flatMap((pattern) => [pattern, \`.pi/\${pattern}\`]);
}

/** 検査範囲から外す領域の glob。開発基盤の除外は product-ready が移行時に挿入する。 */
export const EXCLUDED_AREAS: readonly string[] = [
  ...withPi(['**/node_modules/**', '**/dist/**']),
  // product-ready: 開発基盤の除外
];

/** 変異だけを外す glob。テスト・Fixture は再評価専用として別に扱う。 */
const MUTATION_EXCLUDES = withPi([
  '**/*.d.ts',
  '**/*.{test,spec}.*',
  '**/__tests__/**',
  '**/*.fixture.*',
  'test/**',
  '**/*.config.*',
]);

export default defineConfig({
  include: withPi(['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}']),
  exclude: [...EXCLUDED_AREAS, ...MUTATION_EXCLUDES],
});
`;

/** 初期提供時の ROADMAP テンプレートの骨組み */
export const ROADMAP_SKELETON = [
  '# Roadmap',
  '',
  '## 0.1.x (.5 or more)',
  '',
  '| No | Ver | Issue | Priority | Title |',
  '|---|---|---|---|---|',
].join('\n');

/** 移行後の ROADMAP.md の中身 */
export const ROADMAP_SKELETON_TEXT = `${ROADMAP_SKELETON}\n`;

/** テストで使う ROADMAP テンプレートの全文 */
export const ROADMAP_TEMPLATE_TEXT = [
  '# Roadmap format',
  '',
  '## Skeleton',
  '',
  '```md',
  ROADMAP_SKELETON,
  '```',
  '',
].join('\n');

/** 移行用 README テンプレートの骨組み */
const README_SKELETON = [
  '# <name>',
  '',
  '## What is in it',
  '',
  '### Product',
  '',
  '### Default',
  '',
  '## Getting started',
  '',
  '## License',
].join('\n');

/** テストで使う README テンプレートの全文 */
export const README_TEMPLATE_TEXT = [
  '# Readme format',
  '',
  '## Skeleton',
  '',
  '```md',
  README_SKELETON,
  '```',
  '',
].join('\n');

/** 移行前 README の英語の見出し */
export const README_SOURCE_HEADINGS = ['Roadmap & Issue', 'Agent', 'Checks'] as const;

/** 移行前 README の英語の段落 */
export const README_PARAGRAPHS_EN = [
  'Direction stays traceable.',
  'Work runs through a harness.',
  'Gates stay consistent.',
];

/** 移行前 README の日本語の段落 */
export const README_PARAGRAPHS_JA = [
  '方向を記録に残す。',
  '作業を harness で進める。',
  '検査をそろえる。',
];

/** 保つべき DEFINITION.md の内容 */
export const DEFINITION_TEXT = '# DEFINITION\n\n記入済みの定義\n';

/** 移行前 README の本文を作る */
function sourceReadme(paragraphs: readonly string[]): string {
  const body = README_SOURCE_HEADINGS.map(
    (heading, index) => `### ${heading}\n\n${paragraphs[index]}\n`,
  ).join('\n');
  return `# old\n\n## What is in it\n\n${body}`;
}

/**
 * 移行前のプロジェクトを一時ディレクトリに作る。
 * 記録・文書・設定・テンプレート・移行許可を含み、一部はテストで壊して使う。
 * @returns プロジェクトのルート
 */
export function makeProject(): string {
  const root = fakeRoot();
  writeFile(root, 'package.json', '{"type":"module"}\n');
  writeFile(root, STARTER_AT, '移行許可\n');
  writeFile(root, 'vitest.config.ts', VITEST_CONFIG_TEXT);
  writeFile(root, 'mutator.config.ts', MUTATOR_CONFIG_TEXT);
  writeFile(root, 'rules/roadmap.md', ROADMAP_TEMPLATE_TEXT);
  writeFile(root, 'rules/readme.format.md', README_TEMPLATE_TEXT);
  writeFile(root, 'ROADMAP.md', '# Roadmap\n\n## old\n');
  writeFile(root, 'DEFINITION.md', DEFINITION_TEXT);
  writeFile(root, 'README.md', sourceReadme(README_PARAGRAPHS_EN));
  writeFile(root, 'README.ja.md', sourceReadme(README_PARAGRAPHS_JA));
  const records: readonly (readonly [string, string])[] = [
    ['01not_yet', '261130_CIM_01'],
    ['10wip', '261130_CIM_02'],
    ['20in_review', '261130_CIM_03'],
    ['30done', '261130_CIM_04'],
    ['40pending', '261130_CIM_05'],
    ['99archive', '261130_CIM_06'],
  ];
  for (const [state, name] of records) {
    writeFile(root, `${RECORDS_DIR}/${state}/${name}.md`, '記録の本文\n');
  }
  mkdirSync(join(root, RECORDS_DIR, 'empty'), { recursive: true });
  writeFile(root, `${RECORDS_DIR}/note.txt`, 'issue 以外のファイル\n');
  writeFile(root, 'issue/management/index.ts', 'export {};\n');
  writeFile(root, 'issue/mutation-check/index.ts', 'export {};\n');
  writeFile(root, 'starter/config/sync.json', '{"starter":"custom","pull":["custom"],"push":[]}\n');
  writeFile(root, 'custom.txt', '独自ファイル\n');
  return root;
}

/**
 * リポジトリのディレクトリを一時プロジェクトへ写す。
 * @param root 一時プロジェクトのルート
 * @param rel リポジトリのルートからの相対パス
 */
export function copyRepoDir(root: string, rel: string): void {
  const target = join(root, rel);
  rmSync(target, { recursive: true, force: true });
  cpSync(join(process.cwd(), rel), target, { recursive: true });
}

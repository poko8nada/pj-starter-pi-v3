import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  linkNodeBin,
  linkNodeModule,
  writeFile,
} from '../../tooling/test-support/file-tree.fixture.ts';
import {
  README_SOURCE_HEADINGS,
  RECORDS_DIR,
  ROADMAP_SKELETON_TEXT,
  RUN_FLAG,
  STARTER_AT,
  copyRepoDir,
  makeProject,
} from './product-ready.fixture.ts';

const PRODUCT_READY = join(process.cwd(), 'starter', 'product-ready', 'index.ts');

interface RunOut {
  readonly status: number;
  readonly output: string;
  readonly errors: string;
}

function runNode(script: string, args: readonly string[], cwd: string): RunOut {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  return { status: result.status ?? 1, output: result.stdout ?? '', errors: result.stderr ?? '' };
}

function runProductReady(root: string, args: readonly string[]): RunOut {
  return runNode(PRODUCT_READY, args, root);
}

function runRootVitest(root: string): RunOut {
  return runNode(join(root, 'tooling', 'vitest', 'index.ts'), ['run'], root);
}

function linkVitest(root: string): void {
  linkNodeBin(root, 'vitest');
  linkNodeModule(root, 'vitest');
}

function writeTest(root: string, rel: string, label: string): void {
  writeFile(
    root,
    rel,
    `import { appendFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('runs', () => {
  appendFileSync('runs.log', '${label}\\n');
  expect(true).toBe(true);
});
`,
  );
}

function runsOf(root: string): readonly string[] {
  const path = join(root, 'runs.log');
  if (!existsSync(path)) {
    return [];
  }
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line !== '');
}

function clearRuns(root: string): void {
  rmSync(join(root, 'runs.log'), { force: true });
}

const TARGETS_PROBE = `import { globSync } from 'node:fs';
import { loadConfig } from '@mizchi/mutator';

const root = process.cwd();
const loaded = await loadConfig(root);
if (!loaded) throw new Error('mutator config not found');
const defaults = [
  '**/node_modules/**',
  '**/*.d.ts',
  '**/*.{test,spec}.*',
  '**/__tests__/**',
];
const include = loaded.config.include ?? [];
const exclude = [...defaults, ...(loaded.config.exclude ?? [])];
const files = globSync([...include], { cwd: root, exclude })
  .filter((file) => /\\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(file))
  .toSorted();
console.log(JSON.stringify(files));
`;

function manualTargets(root: string): readonly string[] {
  const probe = writeFile(root, 'test/targets-probe.mjs', TARGETS_PROBE);
  const result = runNode(probe, [], root);
  if (result.status !== 0) {
    throw new Error(`targets probe failed: ${result.errors}`);
  }
  const parsed: unknown = JSON.parse(result.output.trim());
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) {
    throw new Error('targets probe output must be an array of strings');
  }
  return parsed;
}

function canCheckPermissions(): boolean {
  return !(typeof process.getuid === 'function' && process.getuid() === 0);
}

function mutationProbe(id: string, issuePath: string): string {
  return `import { classifyFile } from './tooling/mutator/index.ts';
import { run } from './issue/mutation-check/index.ts';

const report = {
  version: 1,
  score: null,
  counts: {},
  gaps: [],
  warnings: [],
  comparison: 'unavailable',
  findings: [],
};
const git = {
  parentCommit: () => ({ kind: 'resolved', commit: '1111111' }),
  commitsSince: () => ({ kind: 'listed', commits: ['aaaaaaa'] }),
  workingChanges: () => ({ kind: 'listed', files: [${JSON.stringify(issuePath)}] }),
  diffFiles: () => ({ kind: 'listed', files: ['src/product.ts'] }),
  diffChangedLines: () => ({ kind: 'ready', lines: [{ first: 1, last: 1 }] }),
};
const mutator = {
  run: async () => ({ kind: 'result', exitCode: 0, report }),
  discard: () => {},
};
const outcome = await run(['--issue', ${JSON.stringify(id)}], {
  root: process.cwd(),
  progressFd: process.stderr.fd,
  env: process.env,
  git,
  classifyFile,
  mutator,
});
console.log(JSON.stringify({ kind: outcome.kind, exitCode: outcome.exitCode }));
`;
}

describe('移行後のプロダクトの検査対象', () => {
  it('移行後に Vitest を実行 → 独自配置のプロダクトテストだけが実行される', () => {
    const root = makeProject();
    linkVitest(root);
    const productTests = [
      ['src/product.test.ts', 'product-src'],
      ['app/product.test.ts', 'product-app'],
      ['lib/product.test.ts', 'product-lib'],
    ] as const;
    for (const [rel, label] of productTests) {
      writeTest(root, rel, label);
    }
    const developmentTests = [
      ['tooling/tool.test.ts', 'harness-tooling'],
      ['issue/management/mgmt.test.ts', 'harness-management'],
      ['starter/sync/sync.test.ts', 'harness-starter'],
      ['.pi/extensions/sample/index.test.ts', 'pi'],
    ] as const;
    for (const [rel, label] of developmentTests) {
      writeTest(root, rel, label);
    }

    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    const result = runNode(join(process.cwd(), 'tooling', 'vitest', 'index.ts'), ['run'], root);

    expect(result.status).toBe(0);
    expect(runsOf(root).toSorted()).toEqual(productTests.map(([, label]) => label).toSorted());
  });

  it('移行後にプロダクトテストが 0 件 → 失敗せず正常終了する', () => {
    const root = makeProject();
    linkVitest(root);
    writeTest(root, 'tooling/sample.test.ts', 'harness');

    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    const result = runNode(join(process.cwd(), 'tooling', 'vitest', 'index.ts'), ['run'], root);

    expect(result.status).toBe(0);
    expect(runsOf(root)).toEqual([]);
  });

  it('移行後に Mutator 設定を読み込む → 開発基盤 5 領域の実装・テスト・fixture を外し、プロダクトの実装を残す', () => {
    const root = makeProject();
    linkNodeModule(root, '@mizchi/mutator');
    const areas = [
      '.pi/extensions/sample',
      'tooling/sample',
      'starter/sync',
      'issue/management',
      'issue/mutation-check',
    ] as const;
    const harnessFiles: string[] = [];
    for (const area of areas) {
      harnessFiles.push(`${area}/sample.ts`);
      harnessFiles.push(`${area}/sample.test.ts`);
      harnessFiles.push(`${area}/sample.fixture.ts`);
    }
    for (const rel of [...harnessFiles, 'src/product.ts']) {
      writeFile(root, rel, 'export const value = 1;\n');
    }

    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);

    expect(manualTargets(root)).toEqual(['src/product.ts']);
  });

  it('移行後に Vitest の除外だけを変える → 実行対象に反映され、Mutator の対象は変わらない', () => {
    const root = makeProject();
    linkVitest(root);
    linkNodeModule(root, '@mizchi/mutator');
    writeTest(root, 'src/a.test.ts', 'src');
    writeTest(root, 'extra/b.test.ts', 'extra');
    writeFile(root, 'src/product.ts', 'export const value = 1;\n');

    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    const targetsBefore = manualTargets(root);
    expect(targetsBefore).toEqual(['src/product.ts']);
    const configPath = join(root, 'vitest.config.ts');
    const config = readFileSync(configPath, 'utf8');
    const narrowed = config.replace(
      'exclude: [...configDefaults.exclude, ...HARNESS_EXCLUDES],',
      "exclude: [...configDefaults.exclude, ...HARNESS_EXCLUDES, 'extra/**'],",
    );
    expect(narrowed).not.toBe(config);
    writeFile(root, 'vitest.config.ts', narrowed);
    clearRuns(root);
    const result = runNode(join(process.cwd(), 'tooling', 'vitest', 'index.ts'), ['run'], root);

    expect(result.status).toBe(0);
    expect(runsOf(root).toSorted()).toEqual(['src']);
    expect(manualTargets(root)).toEqual(targetsBefore);
  });

  it('移行後に Mutator の除外だけを変える → 変異対象から外れ、Vitest の実行対象は変わらない', () => {
    const root = makeProject();
    linkVitest(root);
    linkNodeModule(root, '@mizchi/mutator');
    writeTest(root, 'src/a.test.ts', 'src');
    writeTest(root, 'extra/b.test.ts', 'extra');
    writeFile(root, 'src/product.ts', 'export const value = 1;\n');
    writeFile(root, 'src/other.ts', 'export const other = 2;\n');

    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    expect(manualTargets(root)).toEqual(['src/other.ts', 'src/product.ts']);
    const configPath = join(root, 'mutator.config.ts');
    const config = readFileSync(configPath, 'utf8');
    const updated = config.replace(
      "  'issue/mutation-check/**',\n];",
      "  'issue/mutation-check/**',\n  'src/product.ts',\n];",
    );
    expect(updated).not.toBe(config);
    writeFile(root, 'mutator.config.ts', updated);
    expect(manualTargets(root)).toEqual(['src/other.ts']);
    clearRuns(root);
    const result = runNode(join(process.cwd(), 'tooling', 'vitest', 'index.ts'), ['run'], root);

    expect(result.status).toBe(0);
    expect(runsOf(root).toSorted()).toEqual(['extra', 'src']);
  });
});

describe('移行後の手動復元とスターター除去', () => {
  it('途中失敗後に完了分を手動で戻して原因を解消する → 再実行して移行を完了できる', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const root = makeProject();
    const names = [
      'vitest.config.ts',
      'mutator.config.ts',
      'ROADMAP.md',
      'README.md',
      'README.ja.md',
    ] as const;
    const backups = new Map(
      names.map((name) => [name, readFileSync(join(root, name), 'utf8')] as const),
    );
    chmodSync(join(root, 'README.md'), 0o444);
    let failed: RunOut;
    try {
      failed = runProductReady(root, [RUN_FLAG]);
    } finally {
      chmodSync(join(root, 'README.md'), 0o644);
    }

    expect(failed.status).toBe(1);
    expect(failed.errors).toContain('failed: README.md:');
    expect(existsSync(join(root, STARTER_AT))).toBe(true);
    expect(existsSync(join(root, RECORDS_DIR))).toBe(true);
    expect(readFileSync(join(root, 'vitest.config.ts'), 'utf8')).not.toBe(
      backups.get('vitest.config.ts'),
    );
    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe(ROADMAP_SKELETON_TEXT);
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe(backups.get('README.md'));

    for (const [name, content] of backups) {
      writeFile(root, name, content);
    }
    const retry = runProductReady(root, [RUN_FLAG]);

    expect(retry.status).toBe(0);
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
    expect(existsSync(join(root, RECORDS_DIR))).toBe(false);
    expect(readFileSync(join(root, 'vitest.config.ts'), 'utf8')).not.toBe(
      backups.get('vitest.config.ts'),
    );
    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe(ROADMAP_SKELETON_TEXT);
    for (const name of ['README.md', 'README.ja.md']) {
      const text = readFileSync(join(root, name), 'utf8');
      expect(text).not.toContain('# old');
      expect(text).toContain('### Default');
    }
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    const defaultLine = `- ${README_SOURCE_HEADINGS[0]}: `;
    expect(readme).toContain(defaultLine);
  });

  it('移行後に starter を外したプロダクト → 品質検査とテストをスターター管理機能なしで実行できる', () => {
    const root = makeProject();
    copyRepoDir(root, 'tooling');
    copyRepoDir(root, 'issue/management');
    copyRepoDir(root, 'issue/mutation-check');
    linkVitest(root);
    linkNodeBin(root, 'oxlint');
    linkNodeModule(root, 'oxlint');
    writeFile(root, 'src/product.ts', 'export const value = 1;\n');
    writeTest(root, 'src/product.test.ts', 'product');

    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    rmSync(join(root, 'starter'), { recursive: true, force: true });
    expect(existsSync(join(root, 'starter'))).toBe(false);

    const lint = runNode(
      join(root, 'tooling', 'checks', 'lint', 'index.ts'),
      ['--files', 'src/product.ts'],
      root,
    );
    expect(lint.status).toBe(0);
    const tests = runRootVitest(root);
    expect(tests.status).toBe(0);
    expect(runsOf(root).toSorted()).toEqual(['product']);
  });

  it('移行後に starter を外したプロダクト → 新規 issue の変異検査をスターター管理機能なしで実行できる', () => {
    const root = makeProject();
    copyRepoDir(root, 'tooling');
    copyRepoDir(root, 'issue/management');
    copyRepoDir(root, 'issue/mutation-check');
    linkNodeModule(root, '@mizchi/mutator');
    writeFile(root, 'src/product.ts', 'export const value = 1;\n');

    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    rmSync(join(root, 'starter'), { recursive: true, force: true });

    const management = join(root, 'issue', 'management', 'index.ts');
    const added = runNode(management, ['--add', 'NEW', 'product change', 'mid'], root);
    expect(added.status).toBe(0);
    const created = readdirSync(join(root, RECORDS_DIR, '01not_yet')).filter((name) =>
      name.endsWith('_NEW_01.md'),
    );
    expect(created).toHaveLength(1);
    const file = created[0] ?? '';
    const id = file.replace(/\.md$/u, '');
    expect(id).toMatch(/_NEW_01$/u);
    rmSync(join(root, RECORDS_DIR, '01not_yet', file));
    const issuePath = `issue/records/10wip/${id}.md`;
    writeFile(
      root,
      issuePath,
      [
        '# an issue:mid',
        '',
        '## Todos',
        '',
        '1. change Commit: aaaaaaa',
        '',
        '## Pre-review Confirmation',
        '',
        '### Outcomes',
        '',
        '### Capabilities',
        '',
      ].join('\n'),
    );
    const probe = writeFile(root, 'probe.ts', mutationProbe(id, issuePath));

    const result = runNode(probe, [], root);

    expect(result.status).toBe(0);
    expect(result.output).toContain('"kind":"result"');
    expect(result.output).toContain('"exitCode":0');
    expect(existsSync(join(root, 'starter'))).toBe(false);
  });
});

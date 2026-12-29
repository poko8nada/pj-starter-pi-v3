import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fakeRoot,
  linkNodeBin,
  linkNodeModule,
  writeFile,
  writeJson,
} from '../../tooling/test-support/file-tree.fixture.ts';
import { main as syncMain } from '../sync/index.ts';
import { ONLY_FLAG, RUN_FLAG } from './product-ready.fixture.ts';

const PRODUCT_READY = join(process.cwd(), 'starter', 'product-ready', 'index.ts');
const VITEST_ENTRY = join(process.cwd(), 'tooling', 'vitest', 'index.ts');
const RULES = join(process.cwd(), 'rules');
const STARTER_AT = 'starter/product-ready/.starter';
const RECORDS_DIR = 'issue/records';
const AREA_FILES = [
  '.pi/extensions/sample/index.ts',
  'tooling/sample/index.ts',
  'starter/sync/sample.ts',
  'issue/management/sample.ts',
  'issue/mutation-check/sample.ts',
];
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
const PROBE = `import { classifyFile } from './tooling/mutator/index.ts';
import { run } from './issue/mutation-check/index.ts';

const id = '261231_NEW_01';
const issuePath = 'issue/records/10wip/' + id + '.md';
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
  workingChanges: () => ({ kind: 'listed', files: [issuePath] }),
  diffFiles: () => ({ kind: 'listed', files: ['src/product.ts'] }),
  diffChangedLines: () => ({ kind: 'ready', lines: [{ first: 1, last: 1 }] }),
};
const mutator = {
  run: async () => ({ kind: 'result', exitCode: 0, report }),
  discard: () => {},
};
const outcome = await run(['--issue', id], {
  root: process.cwd(),
  progressFd: process.stderr.fd,
  env: process.env,
  git,
  classifyFile,
  mutator,
});
console.log(JSON.stringify({ kind: outcome.kind, exitCode: outcome.exitCode }));
`;

interface RunOut {
  readonly status: number;
  readonly output: string;
  readonly errors: string;
}

function runNode(script: string, args: readonly string[], cwd: string): RunOut {
  const result = spawnSync('node', [script, ...args], { cwd, encoding: 'utf8' });
  return { status: result.status ?? 1, output: result.stdout ?? '', errors: result.stderr ?? '' };
}

function runProductReady(root: string, args: readonly string[]): RunOut {
  return runNode(PRODUCT_READY, args, root);
}

function runVitest(root: string, args: readonly string[] = []): RunOut {
  return runNode(VITEST_ENTRY, ['run', ...args], root);
}

function makeProject(): string {
  const root = fakeRoot();
  writeFile(root, 'package.json', '{"type":"module"}\n');
  writeFile(
    root,
    'vitest.config.ts',
    readFileSync(join(process.cwd(), 'vitest.config.ts'), 'utf8'),
  );
  writeFile(
    root,
    'mutator.config.ts',
    readFileSync(join(process.cwd(), 'mutator.config.ts'), 'utf8'),
  );
  writeFile(root, STARTER_AT, '');
  for (const name of ['roadmap.md', 'readme.format.md']) {
    writeFile(root, join('rules', name), readFileSync(join(RULES, name), 'utf8'));
  }
  return root;
}

function linkVitest(root: string): void {
  linkNodeBin(root, 'vitest');
  linkNodeModule(root, 'vitest');
}

function addTest(root: string, rel: string, label: string): void {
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

function copyProductTooling(root: string): void {
  for (const rel of ['tooling', 'issue/management', 'issue/mutation-check']) {
    cpSync(join(process.cwd(), rel), join(root, rel), { recursive: true });
  }
}

function migratedSyncProject(): { readonly product: string; readonly starter: string } {
  const product = makeProject();
  const starter = fakeRoot();
  writeFile(starter, 'starter/product-ready/.starter', '');
  writeFile(starter, 'starter/product-ready/improvement.ts', 'export const improved = 1;\n');
  writeFile(starter, 'rules/roadmap.md', '# starter roadmap\n');
  writeFile(product, 'rules/roadmap.md', '# product roadmap\n');
  writeJson(product, 'starter/config/sync.json', {
    starter,
    pull: ['rules', 'starter'],
    push: ['rules', 'starter'],
  });
  return { product, starter };
}

function writeDocs(root: string): void {
  writeFile(root, 'ROADMAP.md', '# Roadmap\n\n## old\n');
  writeFile(root, 'DEFINITION.md', '# DEFINITION\n\n記入済み\n');
  const readme = `# old

## What is in it

### One

First.

### Two

Second.
`;
  writeFile(root, 'README.md', readme);
  writeFile(root, 'README.ja.md', readme);
}

describe('migration: vitest projects', () => {
  it('(happy) 移行前にプロダクトと開発基盤のテストがある → root・harness・piで該当するテストが重複なく実行される', () => {
    const root = makeProject();
    linkVitest(root);
    const entries: readonly (readonly [string, string])[] = [
      ['src/product.test.ts', 'product-src'],
      ['app/product.test.ts', 'product-app'],
      ['tooling/tool.test.ts', 'harness-tooling'],
      ['issue/management/mgmt.test.ts', 'harness-management'],
      ['starter/sync/sync.test.ts', 'harness-starter'],
      ['.pi/extensions/sample/index.test.ts', 'pi'],
    ];
    for (const [rel, label] of entries) {
      addTest(root, rel, label);
    }
    const result = runVitest(root);
    expect(result.status).toBe(0);
    expect(runsOf(root).toSorted()).toEqual(entries.map(([, label]) => label).toSorted());
  });

  it('(happy) 移行後にプロダクト独自の配置と開発基盤が共存する → プロダクトのテストだけが配置を限定されず実行される', () => {
    const root = makeProject();
    linkVitest(root);
    const entries: readonly (readonly [string, string])[] = [
      ['src/product.test.ts', 'product-src'],
      ['app/product.test.ts', 'product-app'],
      ['lib/product.test.ts', 'product-lib'],
    ];
    for (const [rel, label] of entries) {
      addTest(root, rel, label);
    }
    addTest(root, 'tooling/tool.test.ts', 'harness-tooling');
    addTest(root, '.pi/extensions/sample/index.test.ts', 'pi');
    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    const result = runVitest(root);
    expect(result.status).toBe(0);
    expect(runsOf(root).toSorted()).toEqual(['product-app', 'product-lib', 'product-src']);
  });

  it('(happy) --onlyで初期化対象を絞った → 通常の移行と同じ開発基盤の除外範囲になる', () => {
    const cases: readonly (readonly string[])[] = [
      [RUN_FLAG],
      [RUN_FLAG, ONLY_FLAG, 'issues'],
      [RUN_FLAG, ONLY_FLAG, 'replace'],
    ];
    const results = cases.map((args) => {
      const root = makeProject();
      expect(runProductReady(root, args).status).toBe(0);
      return {
        vitest: readFileSync(join(root, 'vitest.config.ts'), 'utf8'),
        mutator: readFileSync(join(root, 'mutator.config.ts'), 'utf8'),
      };
    });
    const normal = results[0];
    expect(normal).toBeDefined();
    expect(results[1]).toEqual(normal);
    expect(results[2]).toEqual(normal);
  });

  it('(empty) 移行直後にプロダクトのテストがない → テストが0件であることだけでは失敗しない', () => {
    const root = makeProject();
    linkVitest(root);
    addTest(root, 'tooling/sample.test.ts', 'harness');
    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    const result = runVitest(root);
    expect(result.status).toBe(0);
    expect(runsOf(root)).toEqual([]);
  });
});

describe('migration: mutator targets', () => {
  it('(happy) 移行前と移行後に5領域とプロダクトの実装がある → 移行前は両方、移行後はプロダクトの実装だけが変異対象になる', () => {
    const root = makeProject();
    linkNodeModule(root, '@mizchi/mutator');
    for (const file of [...AREA_FILES, 'src/product.ts']) {
      writeFile(root, file, 'export const value = 1;\n');
    }
    const before = manualTargets(root);
    for (const file of AREA_FILES) {
      expect(before).toContain(file);
    }
    expect(before).toContain('src/product.ts');
    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    const after = manualTargets(root);
    expect(after).toEqual(['src/product.ts']);
  });

  it('(happy) 移行後にMutatorの除外領域だけを変更する → 追加した除外領域のFixtureは再評価に使われない', () => {
    const root = makeProject();
    linkNodeModule(root, '@mizchi/mutator');
    copyProductTooling(root);
    writeFile(root, 'custom/widget.fixture.ts', 'export const value = 1;\n');
    writeFile(
      root,
      'probe.ts',
      "import { classifyFile } from './tooling/mutator/index.ts';\nconsole.log(classifyFile('custom/widget.fixture.ts'));\n",
    );
    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    const before = runNode(join(root, 'probe.ts'), [], root);
    expect(before.status).toBe(0);
    expect(before.output.trim()).toBe('reevaluation');
    const configPath = join(root, 'mutator.config.ts');
    const config = readFileSync(configPath, 'utf8');
    const updated = config.replace(
      "  'issue/mutation-check/**',\n];",
      "  'issue/mutation-check/**',\n  'custom/**',\n];",
    );
    expect(updated).not.toBe(config);
    writeFile(root, 'mutator.config.ts', updated);
    const after = runNode(join(root, 'probe.ts'), [], root);
    expect(after.status).toBe(0);
    expect(after.output.trim()).toBe('outside');
  });

  it('(happy) 移行後にVitestの検査範囲だけを変更する → Mutatorの設定を変えずに新しいテスト範囲が反映される', () => {
    const root = makeProject();
    linkVitest(root);
    addTest(root, 'src/a.test.ts', 'src');
    addTest(root, 'extra/b.test.ts', 'extra');
    const configPath = join(root, 'vitest.config.ts');
    const initial = readFileSync(configPath, 'utf8');
    const narrowed = initial.replace(
      'exclude: [...configDefaults.exclude, ...HARNESS_EXCLUDES],',
      "exclude: [...configDefaults.exclude, ...HARNESS_EXCLUDES, 'extra/**'],",
    );
    expect(narrowed).not.toBe(initial);
    writeFile(root, 'vitest.config.ts', narrowed);
    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    const mutatorAfter = readFileSync(join(root, 'mutator.config.ts'), 'utf8');
    const first = runVitest(root);
    expect(first.status).toBe(0);
    expect(runsOf(root).toSorted()).toEqual(['src']);
    clearRuns(root);
    const migrated = readFileSync(configPath, 'utf8');
    const widened = migrated.replace(
      "exclude: [...configDefaults.exclude, ...HARNESS_EXCLUDES, 'extra/**'],",
      'exclude: [...configDefaults.exclude, ...HARNESS_EXCLUDES],',
    );
    expect(widened).not.toBe(migrated);
    writeFile(root, 'vitest.config.ts', widened);
    const second = runVitest(root);
    expect(second.status).toBe(0);
    expect(runsOf(root).toSorted()).toEqual(['extra', 'src']);
    expect(readFileSync(join(root, 'mutator.config.ts'), 'utf8')).toBe(mutatorAfter);
  });
});

describe('migration: sync and post-migration checks', () => {
  it('(error) 移行後のプロダクトでスターターの改善を取り込んでから初期化を要求する → 移行許可が復活せず拒否する', () => {
    const { product, starter } = migratedSyncProject();
    expect(runProductReady(product, [RUN_FLAG]).status).toBe(0);
    expect(syncMain(['pull', '--run'], homedir(), product)).toBe(0);
    expect(existsSync(join(product, 'starter/product-ready/improvement.ts'))).toBe(true);
    expect(existsSync(join(product, STARTER_AT))).toBe(false);
    expect(existsSync(join(starter, STARTER_AT))).toBe(true);
    expect(runProductReady(product, [RUN_FLAG]).status).toBe(1);
  });

  it('(happy) 移行済みのプロダクトとスターターで双方向に同期する → 同期後も開発基盤の除外が維持される', () => {
    const { product, starter } = migratedSyncProject();
    linkNodeModule(product, '@mizchi/mutator');
    for (const file of [...AREA_FILES, 'src/product.ts']) {
      writeFile(product, file, 'export const value = 1;\n');
    }
    expect(runProductReady(product, [RUN_FLAG]).status).toBe(0);
    const vitestBefore = readFileSync(join(product, 'vitest.config.ts'), 'utf8');
    const mutatorBefore = readFileSync(join(product, 'mutator.config.ts'), 'utf8');
    writeFile(product, 'rules/roadmap.md', '# product changed\n');
    expect(syncMain(['push', '--run'], homedir(), product)).toBe(0);
    expect(readFileSync(join(starter, 'rules/roadmap.md'), 'utf8')).toBe('# product changed\n');
    writeFile(starter, 'rules/roadmap.md', '# starter changed\n');
    expect(syncMain(['pull', '--run'], homedir(), product)).toBe(0);
    expect(readFileSync(join(product, 'rules/roadmap.md'), 'utf8')).toBe('# starter changed\n');
    expect(existsSync(join(product, STARTER_AT))).toBe(false);
    expect(readFileSync(join(product, 'vitest.config.ts'), 'utf8')).toBe(vitestBefore);
    expect(readFileSync(join(product, 'mutator.config.ts'), 'utf8')).toBe(mutatorBefore);
    expect(manualTargets(product)).toEqual(['src/product.ts']);
  });

  it('(happy) 移行後の一時プロジェクトからstarterを取り除く → スターター管理機能なしで品質検査とテストを実行できる', () => {
    const root = makeProject();
    copyProductTooling(root);
    linkVitest(root);
    linkNodeBin(root, 'oxlint');
    linkNodeModule(root, 'oxlint');
    addTest(root, 'src/product.test.ts', 'product');
    writeFile(root, 'src/product.ts', 'export const value = 1;\n');
    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    rmSync(join(root, 'starter'), { recursive: true, force: true });
    expect(existsSync(join(root, 'starter'))).toBe(false);
    const lint = runNode(
      join(root, 'tooling', 'checks', 'lint', 'index.ts'),
      ['--files', 'src/product.ts'],
      root,
    );
    expect(lint.status).toBe(0);
    const tests = runNode(join(root, 'tooling', 'vitest', 'index.ts'), ['run'], root);
    expect(tests.status).toBe(0);
    expect(runsOf(root)).toEqual(['product']);
  });

  it('(happy) 移行後の一時プロジェクトからstarterを取り除く → 新規Issueの変更を変異検査できる', () => {
    const root = makeProject();
    copyProductTooling(root);
    linkNodeModule(root, '@mizchi/mutator');
    writeFile(root, 'src/product.ts', 'export const value = 1;\n');
    expect(runProductReady(root, [RUN_FLAG]).status).toBe(0);
    rmSync(join(root, 'starter'), { recursive: true, force: true });
    const management = join(root, 'issue', 'management', 'index.ts');
    expect(runNode(management, ['--add', 'NEW', 'product change', 'mid'], root).status).toBe(0);
    const listed = runNode(management, ['--list', 'not_yet'], root);
    expect(listed.status).toBe(0);
    const id = listed.output.trim().split(' ')[0] ?? '';
    expect(id).toMatch(/_NEW_01$/);
    expect(existsSync(join(root, 'issue', 'records', '01not_yet', `${id}.md`))).toBe(true);
    writeFile(
      root,
      'issue/records/10wip/261231_NEW_01.md',
      '# an issue:mid\n\n## Todos\n\n1. change Commit: aaaaaaa\n\n## Pre-review Confirmation\n\n### Outcomes\n\n### Capabilities\n',
    );
    writeFile(root, 'probe.ts', PROBE);
    const result = runNode(join(root, 'probe.ts'), [], root);
    expect(result.status).toBe(0);
    expect(result.output).toContain('"kind":"result"');
    expect(existsSync(join(root, 'starter'))).toBe(false);
  });

  it('(happy) 途中失敗後にREADMEの手順どおり戻して原因を解消する → 再実行して移行できる', () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) {
      return;
    }
    const root = makeProject();
    writeDocs(root);
    writeFile(root, join(RECORDS_DIR, '01not_yet', '261130_CIM_01.md'), '記録\n');
    const backups = new Map<string, string>();
    for (const rel of [
      'vitest.config.ts',
      'mutator.config.ts',
      'ROADMAP.md',
      'README.md',
      'README.ja.md',
    ]) {
      backups.set(rel, readFileSync(join(root, rel), 'utf8'));
    }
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
    for (const [rel, content] of backups) {
      writeFile(root, rel, content);
    }
    const retry = runProductReady(root, [RUN_FLAG]);
    expect(retry.status).toBe(0);
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
    expect(existsSync(join(root, RECORDS_DIR))).toBe(false);
    expect(readFileSync(join(root, 'vitest.config.ts'), 'utf8')).not.toBe(
      backups.get('vitest.config.ts'),
    );
  });
});

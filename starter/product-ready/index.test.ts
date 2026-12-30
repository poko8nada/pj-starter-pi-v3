import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { writeFile } from '../../tooling/test-support/file-tree.fixture.ts';
import { main } from './index.ts';
import {
  MUTATOR_CONFIG_TEXT,
  ONLY_FLAG,
  README_PARAGRAPHS_EN,
  README_PARAGRAPHS_JA,
  README_SOURCE_HEADINGS,
  RECORDS_DIR,
  ROADMAP_SKELETON,
  ROADMAP_SKELETON_TEXT,
  RUN_FLAG,
  STARTER_AT,
  VITEST_CONFIG_TEXT,
  copyRepoDir,
  makeProject,
  onlyEquals,
} from './product-ready.fixture.ts';

const ISSUES_LINE = 'issues: the whole issue records will be removed.';
const REPLACE_DETAIL = 'these files will be replaced from rules/ templates.';
const AREA_GLOBS = [
  '.pi/**',
  'tooling/**',
  'starter/**',
  'issue/management/**',
  'issue/mutation-check/**',
] as const;

interface RunOut {
  readonly status: number;
  readonly output: string;
  readonly errors: string;
}

function run(root: string, args: readonly string[]): RunOut {
  const output: string[] = [];
  const errors: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => {
    output.push(values.map(String).join(' '));
  });
  const error = vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => {
    errors.push(values.map(String).join(' '));
  });
  try {
    return { status: main(args, root), output: output.join('\n'), errors: errors.join('\n') };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

function snapTree(dir: string): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = (current: string, prefix: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      const full = join(current, entry.name);
      if (entry.isSymbolicLink()) {
        out[rel] = `link:${readlinkSync(full)}`;
      } else if (entry.isDirectory()) {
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

function defaultBullets(text: string): readonly string[] {
  const lines = text.split('\n');
  const index = lines.indexOf('### Default');
  if (index === -1) {
    return [];
  }
  const bullets: string[] = [];
  for (const line of lines.slice(index + 1)) {
    if (line.startsWith('## ')) {
      break;
    }
    if (line.startsWith('- ')) {
      bullets.push(line);
    }
  }
  return bullets;
}

function customSettings(): { readonly vitest: string; readonly mutator: string } {
  return {
    vitest: VITEST_CONFIG_TEXT.replace(
      "const verbose = process.env.TEST_VERBOSE === '1';",
      "const verbose = process.env.TEST_VERBOSE === '1';\nconst keepCustom = true;",
    ),
    mutator: MUTATOR_CONFIG_TEXT.replace(
      "  '**/*.config.*',",
      "  '**/*.config.*',\n  'custom-app/**',",
    ),
  };
}

function canCheckPermissions(): boolean {
  return !(typeof process.getuid === 'function' && process.getuid() === 0);
}

const ONLY_ISSUES_ARGS: readonly (readonly [string, readonly string[]])[] = [
  ['--only issues', [ONLY_FLAG, 'issues']],
  ['--only=issues', [onlyEquals('issues')]],
];

const ONLY_REPLACE_ARGS: readonly (readonly [string, readonly string[]])[] = [
  ['--only replace', [ONLY_FLAG, 'replace']],
  ['--only=replace', [onlyEquals('replace')]],
];

const PERMISSION_FAILURES: readonly (readonly [string, (root: string) => void, string])[] = [
  [
    '.starter がない',
    (root) => {
      rmSync(join(root, STARTER_AT));
    },
    'no migration permission',
  ],
  [
    '.starter がディレクトリ',
    (root) => {
      rmSync(join(root, STARTER_AT));
      mkdirSync(join(root, STARTER_AT), { recursive: true });
    },
    'not a regular file',
  ],
  [
    '.starter が通常ファイルへのリンク',
    (root) => {
      rmSync(join(root, STARTER_AT));
      const target = writeFile(root, 'permission-target.txt', '通常ファイル\n');
      symlinkSync(target, join(root, STARTER_AT));
    },
    'not a regular file',
  ],
  [
    '.starter の状態を確認できない',
    (root) => {
      rmSync(join(root, 'starter', 'product-ready'), { recursive: true, force: true });
      writeFile(root, 'starter/product-ready', 'not a directory\n');
    },
    'cannot check migration permission',
  ],
];

const INVALID_ARGUMENT_CASES: readonly (readonly [string, readonly string[], RegExp])[] = [
  ['未知のオプション', [RUN_FLAG, '--bogus'], /unknown argument: --bogus/],
  ['--only の値がない', [ONLY_FLAG], /missing a value for --only/],
  ['--only の値が空', [onlyEquals('')], /missing a value for --only/],
  ['--only の値が不正', [ONLY_FLAG, 'harness'], /invalid value for --only: harness/],
  ['--only が重複', [ONLY_FLAG, 'issues', onlyEquals('replace')], /duplicate --only/],
];

const PREFLIGHT_FAILURES: readonly (readonly [string, (root: string) => void, RegExp])[] = [
  [
    '移行用コメントが欠けている',
    (root) => {
      writeFile(
        root,
        'mutator.config.ts',
        MUTATOR_CONFIG_TEXT.replace('  // product-ready: 開発基盤の除外\n', ''),
      );
    },
    /mutator\.config\.ts: missing migration marker/,
  ],
  [
    'テンプレートファイルがない',
    (root) => {
      rmSync(join(root, 'rules', 'roadmap.md'));
    },
    /no skeleton file/,
  ],
  [
    '## Skeleton のブロックがない',
    (root) => {
      writeFile(root, 'rules/roadmap.md', '# Roadmap format\n\n## Notes\n\n```md\nWRONG\n```\n');
    },
    /no block under ## Skeleton/,
  ],
  [
    '差し替え元 README に必要な ## 見出しがない',
    (root) => {
      writeFile(root, 'README.md', '# old\n\n## Getting started\n');
    },
    /no such heading: ## What is in it/,
  ],
  [
    '差し替え元 README の ### 見出しに段落がない',
    (root) => {
      writeFile(
        root,
        'README.md',
        [
          '# old',
          '',
          '## What is in it',
          '',
          '### Roadmap & Issue',
          '',
          'Direction stays traceable.',
          '',
          '### Agent',
          '',
          '### Checks',
          '',
          'Gates stay consistent.',
        ].join('\n'),
      );
    },
    /no paragraph under ### Agent/,
  ],
];

describe('product-ready の移行', () => {
  it('移行前のプロダクトで --run なし → 設定・文書・記録・移行許可の予定と見出しを表示し、ツリーを変えない', () => {
    const root = makeProject();
    const before = snapTree(root);
    const result = run(root, []);

    expect(result.status).toBe(0);
    expect(result.errors).toBe('');
    const lines = result.output.split('\n');
    expect(lines).toContain('product:ready — dry run. Add --run to apply.');
    expect(lines).toContain('settings: vitest.config.ts, mutator.config.ts');
    expect(lines).toContain(`permission: ${STARTER_AT} will be removed after migration`);
    expect(lines).toContain(ISSUES_LINE);
    expect(lines).toContain(`replace (3): ${REPLACE_DETAIL}`);
    expect(lines).toContain('  ROADMAP.md');
    expect(lines).toContain('  README.md');
    expect(lines).toContain('  README.ja.md');
    expect(lines).toContain(
      `headings: README headings to fill: ${README_SOURCE_HEADINGS.join(', ')}`,
    );
    expect(result.output).not.toContain('DEFINITION.md');
    expect(snapTree(root)).toEqual(before);
  });

  it('記録も文書もないプロダクトで --run なし → 対象なしの予定だけを表示し、何も作らない', () => {
    const root = makeProject();
    rmSync(join(root, RECORDS_DIR), { recursive: true, force: true });
    for (const name of ['ROADMAP.md', 'README.md', 'README.ja.md']) {
      rmSync(join(root, name), { force: true });
    }
    const before = snapTree(root);
    const result = run(root, []);

    expect(result.status).toBe(0);
    const lines = result.output.split('\n');
    expect(lines).toContain('no issues to remove');
    expect(lines).toContain('no replace to replace');
    expect(result.output).not.toContain('headings:');
    expect(snapTree(root)).toEqual(before);
  });

  it('空の .starter → 通常ファイルとして受け付けて予定を表示する', () => {
    const root = makeProject();
    writeFile(root, STARTER_AT, '');
    const result = run(root, []);
    expect(result.status).toBe(0);
    expect(result.output).toContain('product:ready — dry run. Add --run to apply.');
  });
});

describe('product-ready の適用', () => {
  it.each(ONLY_ISSUES_ARGS)(
    '%s を --run なしで指定 → 記録の予定と共通の設定・許可行だけを表示し、ツリーを変えない',
    (_name, args) => {
      const root = makeProject();
      const before = snapTree(root);
      const result = run(root, args);

      expect(result.status).toBe(0);
      expect(result.errors).toBe('');
      const lines = result.output.split('\n');
      expect(lines).toContain('settings: vitest.config.ts, mutator.config.ts');
      expect(lines).toContain(`permission: ${STARTER_AT} will be removed after migration`);
      expect(lines).toContain(ISSUES_LINE);
      expect(result.output).not.toContain('replace (');
      expect(result.output).not.toContain('headings:');
      expect(snapTree(root)).toEqual(before);
    },
  );

  it.each(ONLY_REPLACE_ARGS)(
    '%s を --run なしで指定 → 文書の予定と見出し、共通の設定・許可行だけを表示し、ツリーを変えない',
    (_name, args) => {
      const root = makeProject();
      const before = snapTree(root);
      const result = run(root, args);

      expect(result.status).toBe(0);
      expect(result.errors).toBe('');
      const lines = result.output.split('\n');
      expect(lines).toContain('settings: vitest.config.ts, mutator.config.ts');
      expect(lines).toContain(`permission: ${STARTER_AT} will be removed after migration`);
      expect(lines).toContain(`replace (3): ${REPLACE_DETAIL}`);
      expect(lines).toContain(
        `headings: README headings to fill: ${README_SOURCE_HEADINGS.join(', ')}`,
      );
      expect(result.output).not.toContain(ISSUES_LINE);
      expect(result.output).not.toContain('no issues to remove');
      expect(snapTree(root)).toEqual(before);
    },
  );

  it('移行前のプロダクトで --run → 設定・文書・記録・許可の順に適用し、保つべきものを残し、再実行を拒否する', () => {
    const root = makeProject();
    copyRepoDir(root, 'issue/management');
    const custom = customSettings();
    writeFile(root, 'vitest.config.ts', custom.vitest);
    writeFile(root, 'mutator.config.ts', custom.mutator);
    const kept = {
      definition: readFileSync(join(root, 'DEFINITION.md'), 'utf8'),
      custom: readFileSync(join(root, 'custom.txt'), 'utf8'),
      syncConfig: readFileSync(join(root, 'starter/config/sync.json'), 'utf8'),
      management: readFileSync(join(root, 'issue/management/index.ts'), 'utf8'),
      mutation: readFileSync(join(root, 'issue/mutation-check/index.ts'), 'utf8'),
    };

    const result = run(root, [RUN_FLAG]);

    expect(result.status).toBe(0);
    expect(result.errors).toBe('');
    const lines = result.output.split('\n');
    expect(lines).toContain('product:ready — applying.');
    expect(lines).toContain(
      `completed: vitest.config.ts, mutator.config.ts, ROADMAP.md, README.md, README.ja.md, issues, ${STARTER_AT}`,
    );
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
    expect(existsSync(join(root, RECORDS_DIR))).toBe(false);
    expect(existsSync(join(root, 'issue/management/index.ts'))).toBe(true);
    expect(existsSync(join(root, 'issue/mutation-check/index.ts'))).toBe(true);
    expect(readFileSync(join(root, 'DEFINITION.md'), 'utf8')).toBe(kept.definition);
    expect(readFileSync(join(root, 'custom.txt'), 'utf8')).toBe(kept.custom);
    expect(readFileSync(join(root, 'starter/config/sync.json'), 'utf8')).toBe(kept.syncConfig);
    expect(readFileSync(join(root, 'issue/management/index.ts'), 'utf8')).toBe(kept.management);
    expect(readFileSync(join(root, 'issue/mutation-check/index.ts'), 'utf8')).toBe(kept.mutation);

    const vitest = readFileSync(join(root, 'vitest.config.ts'), 'utf8');
    expect(vitest).not.toContain('HARNESS_TESTS');
    expect(vitest).not.toContain("name: 'harness'");
    expect(vitest).not.toContain("name: 'pi'");
    expect(vitest).not.toContain('product-ready: 開発基盤');
    expect(vitest).toContain("name: 'root'");
    expect(vitest).toContain('exclude: [...configDefaults.exclude, ...HARNESS_EXCLUDES],');
    expect(vitest).toContain('restoreMocks: true');
    expect(vitest).toContain('passWithNoTests: true');
    expect(vitest).toContain('const keepCustom = true;');

    const mutator = readFileSync(join(root, 'mutator.config.ts'), 'utf8');
    expect(mutator).not.toContain('product-ready: 開発基盤の除外');
    for (const glob of AREA_GLOBS) {
      expect(mutator).toContain(`  '${glob}',`);
    }
    expect(mutator).toContain("  'custom-app/**',");
    expect(mutator).toContain("  ...withPi(['**/node_modules/**', '**/dist/**']),");
    expect(mutator).toContain("  '**/*.fixture.*',");

    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe(ROADMAP_SKELETON_TEXT);
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    expect(readme).toContain('## What is in it');
    expect(readme).toContain('### Product');
    expect(readme).toContain('### Default');
    expect(readme).not.toContain('# old');
    expect(defaultBullets(readme)).toEqual(
      README_SOURCE_HEADINGS.map(
        (heading, index) => `- ${heading}: ${README_PARAGRAPHS_EN[index]}`,
      ),
    );
    const readmeJa = readFileSync(join(root, 'README.ja.md'), 'utf8');
    expect(readmeJa).not.toContain('# old');
    expect(defaultBullets(readmeJa)).toEqual(
      README_SOURCE_HEADINGS.map(
        (heading, index) => `- ${heading}: ${README_PARAGRAPHS_JA[index]}`,
      ),
    );
    expect(readmeJa.split('\n')[0]).toBe(readme.split('\n')[0]);

    const added = spawnSync(
      process.execPath,
      [join(root, 'issue', 'management', 'index.ts'), '--add', 'NEW', '新しい変更', 'mid'],
      { cwd: root, encoding: 'utf8' },
    );
    expect(added.status).toBe(0);
    const created = readdirSync(join(root, RECORDS_DIR, '01not_yet')).filter((name) =>
      name.endsWith('_NEW_01.md'),
    );
    expect(created).toHaveLength(1);

    const beforeRetry = snapTree(root);
    const second = run(root, [RUN_FLAG]);
    expect(second.status).toBe(1);
    expect(second.output).toBe('');
    expect(second.errors.trim().split('\n')).toHaveLength(1);
    expect(second.errors).toContain('no migration permission');
    expect(snapTree(root)).toEqual(beforeRetry);
  });

  it('--only issues で --run → 空の記録領域だけを初期化し、設定移行と許可削除を省かず、壊れた文書テンプレートに触れない', () => {
    const root = makeProject();
    rmSync(join(root, RECORDS_DIR), { recursive: true, force: true });
    mkdirSync(join(root, RECORDS_DIR), { recursive: true });
    const docs = new Map(
      ['ROADMAP.md', 'README.md', 'README.ja.md', 'DEFINITION.md'].map((name) => [
        name,
        readFileSync(join(root, name), 'utf8'),
      ]),
    );
    writeFile(root, 'rules/readme.format.md', 'broken template\n');

    const result = run(root, [RUN_FLAG, ONLY_FLAG, 'issues']);

    expect(result.status).toBe(0);
    expect(result.errors).toBe('');
    expect(existsSync(join(root, RECORDS_DIR))).toBe(false);
    for (const [name, content] of docs) {
      expect(readFileSync(join(root, name), 'utf8')).toBe(content);
    }
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
    expect(readFileSync(join(root, 'vitest.config.ts'), 'utf8')).not.toContain('HARNESS_TESTS');
    expect(readFileSync(join(root, 'mutator.config.ts'), 'utf8')).toContain(
      "  'issue/mutation-check/**',",
    );
    expect(result.output.split('\n')).toContain(
      `completed: vitest.config.ts, mutator.config.ts, issues, ${STARTER_AT}`,
    );
  });

  it('--only replace で --run → 存在する文書だけを置き換え、記録と欠落文書を変えない', () => {
    const root = makeProject();
    rmSync(join(root, 'README.ja.md'));
    const recordsBefore = snapTree(join(root, RECORDS_DIR));
    const definition = readFileSync(join(root, 'DEFINITION.md'), 'utf8');
    const custom = readFileSync(join(root, 'custom.txt'), 'utf8');

    const result = run(root, [RUN_FLAG, ONLY_FLAG, 'replace']);

    expect(result.status).toBe(0);
    expect(result.errors).toBe('');
    expect(snapTree(join(root, RECORDS_DIR))).toEqual(recordsBefore);
    expect(existsSync(join(root, 'README.ja.md'))).toBe(false);
    expect(readFileSync(join(root, 'DEFINITION.md'), 'utf8')).toBe(definition);
    expect(readFileSync(join(root, 'custom.txt'), 'utf8')).toBe(custom);
    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe(ROADMAP_SKELETON_TEXT);
    expect(defaultBullets(readFileSync(join(root, 'README.md'), 'utf8'))).toEqual(
      README_SOURCE_HEADINGS.map(
        (heading, index) => `- ${heading}: ${README_PARAGRAPHS_EN[index]}`,
      ),
    );
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
    expect(readFileSync(join(root, 'vitest.config.ts'), 'utf8')).not.toContain('HARNESS_TESTS');
    expect(readFileSync(join(root, 'mutator.config.ts'), 'utf8')).toContain(
      "  'issue/mutation-check/**',",
    );
    expect(result.output.split('\n')).toContain(
      `completed: vitest.config.ts, mutator.config.ts, ROADMAP.md, README.md, ${STARTER_AT}`,
    );
  });

  it('--only replace で --run かつ記録領域が欠落 → 記録領域を作らず、存在する文書だけを置き換える', () => {
    const root = makeProject();
    rmSync(join(root, RECORDS_DIR), { recursive: true, force: true });

    const result = run(root, [RUN_FLAG, ONLY_FLAG, 'replace']);

    expect(result.status).toBe(0);
    expect(result.errors).toBe('');
    expect(existsSync(join(root, RECORDS_DIR))).toBe(false);
    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe(ROADMAP_SKELETON_TEXT);
    expect(readFileSync(join(root, 'README.md'), 'utf8')).not.toContain('# old');
    expect(readFileSync(join(root, 'README.ja.md'), 'utf8')).not.toContain('# old');
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
    expect(readFileSync(join(root, 'vitest.config.ts'), 'utf8')).not.toContain('HARNESS_TESTS');
    expect(readFileSync(join(root, 'mutator.config.ts'), 'utf8')).toContain(
      "  'issue/mutation-check/**',",
    );
  });
});

describe('product-ready の拒否', () => {
  it.each(PERMISSION_FAILURES)(
    '%s → 理由を示してツリーを変えず拒否する',
    (_name, setup, reason) => {
      const root = makeProject();
      setup(root);
      const before = snapTree(root);

      const result = run(root, [RUN_FLAG]);

      expect(result.status).toBe(1);
      expect(result.output).toBe('');
      expect(result.errors.trim().split('\n')).toHaveLength(1);
      expect(result.errors).toContain(reason);
      expect(snapTree(root)).toEqual(before);
    },
  );

  it.each(INVALID_ARGUMENT_CASES)(
    '引数に %s がある → 理由を示してツリーを変えず拒否する',
    (_name, args, pattern) => {
      const root = makeProject();
      const before = snapTree(root);

      const result = run(root, args);

      expect(result.status).toBe(1);
      expect(result.output).toBe('');
      expect(result.errors.trim().split('\n')).toHaveLength(1);
      expect(result.errors).toMatch(pattern);
      expect(snapTree(root)).toEqual(before);
    },
  );

  it.each(PREFLIGHT_FAILURES)(
    '異常入力として %s → 問題と理由を示し、設定も含めて書き込まず拒否する',
    (_name, setup, pattern) => {
      const root = makeProject();
      setup(root);
      const before = snapTree(root);

      const result = run(root, [RUN_FLAG]);

      expect(result.status).toBe(1);
      expect(result.output).toBe('');
      expect(result.errors.trim().split('\n')).toHaveLength(1);
      expect(result.errors).toMatch(pattern);
      expect(snapTree(root)).toEqual(before);
    },
  );

  it('テンプレートの別の見出しにブロックがあっても → ## Skeleton のブロックだけを使う', () => {
    const root = makeProject();
    writeFile(
      root,
      'rules/roadmap.md',
      [
        '# Roadmap format',
        '',
        '## Notes',
        '',
        '```md',
        'WRONG BLOCK',
        '```',
        '',
        '## Skeleton',
        '',
        '```md',
        ROADMAP_SKELETON,
        '```',
        '',
      ].join('\n'),
    );

    const result = run(root, [RUN_FLAG, ONLY_FLAG, 'replace']);

    expect(result.status).toBe(0);
    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe(ROADMAP_SKELETON_TEXT);
  });
});

describe('product-ready の適用失敗', () => {
  it('最初の設定の保存に失敗する → 完了なしとして後続に進まず、ツリーを変えない', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const root = makeProject();
    const before = snapTree(root);
    chmodSync(join(root, 'vitest.config.ts'), 0o444);
    let result: RunOut;
    try {
      result = run(root, [RUN_FLAG]);
    } finally {
      chmodSync(join(root, 'vitest.config.ts'), 0o644);
    }

    expect(result.status).toBe(1);
    expect(result.errors.split('\n')).toContain('completed: none');
    expect(result.errors).toMatch(
      /failed: vitest\.config\.ts: .*(?:EACCES|EPERM|permission denied)/u,
    );
    expect(snapTree(root)).toEqual(before);
  });

  it('Vitest 設定の保存後に Mutator 設定の保存が失敗する → 完了分だけを残して後続に進まない', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const root = makeProject();
    const vitestBefore = readFileSync(join(root, 'vitest.config.ts'), 'utf8');
    const mutatorBefore = readFileSync(join(root, 'mutator.config.ts'), 'utf8');
    const definitionBefore = readFileSync(join(root, 'DEFINITION.md'), 'utf8');
    const recordsBefore = snapTree(join(root, RECORDS_DIR));
    chmodSync(join(root, 'mutator.config.ts'), 0o444);
    let result: RunOut;
    try {
      result = run(root, [RUN_FLAG]);
    } finally {
      chmodSync(join(root, 'mutator.config.ts'), 0o644);
    }

    expect(result.status).toBe(1);
    expect(result.errors.split('\n')).toContain('completed: vitest.config.ts');
    expect(result.errors).toMatch(
      /failed: mutator\.config\.ts: .*(?:EACCES|EPERM|permission denied)/u,
    );
    expect(readFileSync(join(root, 'vitest.config.ts'), 'utf8')).not.toBe(vitestBefore);
    expect(readFileSync(join(root, 'mutator.config.ts'), 'utf8')).toBe(mutatorBefore);
    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe('# Roadmap\n\n## old\n');
    expect(readFileSync(join(root, 'DEFINITION.md'), 'utf8')).toBe(definitionBefore);
    expect(snapTree(join(root, RECORDS_DIR))).toEqual(recordsBefore);
    expect(existsSync(join(root, STARTER_AT))).toBe(true);
  });

  it('検査設定の変更後に文書の保存が失敗する → 完了分を残して記録と許可を変えない', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const root = makeProject();
    const readmeBefore = readFileSync(join(root, 'README.md'), 'utf8');
    const readmeJaBefore = readFileSync(join(root, 'README.ja.md'), 'utf8');
    const recordsBefore = snapTree(join(root, RECORDS_DIR));
    chmodSync(join(root, 'README.md'), 0o444);
    let result: RunOut;
    try {
      result = run(root, [RUN_FLAG]);
    } finally {
      chmodSync(join(root, 'README.md'), 0o644);
    }

    expect(result.status).toBe(1);
    expect(result.errors.split('\n')).toContain(
      'completed: vitest.config.ts, mutator.config.ts, ROADMAP.md',
    );
    expect(result.errors).toMatch(/failed: README\.md: .*(?:EACCES|EPERM|permission denied)/u);
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe(readmeBefore);
    expect(readFileSync(join(root, 'README.ja.md'), 'utf8')).toBe(readmeJaBefore);
    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe(ROADMAP_SKELETON_TEXT);
    expect(readFileSync(join(root, 'vitest.config.ts'), 'utf8')).not.toContain('HARNESS_TESTS');
    expect(snapTree(join(root, RECORDS_DIR))).toEqual(recordsBefore);
    expect(existsSync(join(root, STARTER_AT))).toBe(true);
  });

  it('記録の初期化中に失敗する → 完了分を残して移行許可を削除しない', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const root = makeProject();
    chmodSync(join(root, RECORDS_DIR), 0o500);
    let result: RunOut;
    try {
      result = run(root, [RUN_FLAG]);
    } finally {
      chmodSync(join(root, RECORDS_DIR), 0o700);
    }

    expect(result.status).toBe(1);
    expect(result.errors.split('\n')).toContain(
      'completed: vitest.config.ts, mutator.config.ts, ROADMAP.md, README.md, README.ja.md',
    );
    expect(result.errors).toMatch(
      /failed: issues: .*(?:EACCES|EPERM|ENOTEMPTY|permission denied)/u,
    );
    expect(existsSync(join(root, RECORDS_DIR))).toBe(true);
    expect(existsSync(join(root, STARTER_AT))).toBe(true);
    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe(ROADMAP_SKELETON_TEXT);
    expect(readFileSync(join(root, 'README.md'), 'utf8')).not.toContain('# old');
  });

  it('最後の移行許可の削除に失敗する → 完了分を残し、移行完了とせず終了コード 1 を返す', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const root = makeProject();
    chmodSync(join(root, 'starter', 'product-ready'), 0o500);
    let result: RunOut;
    try {
      result = run(root, [RUN_FLAG]);
    } finally {
      chmodSync(join(root, 'starter', 'product-ready'), 0o700);
    }

    expect(result.status).toBe(1);
    expect(result.errors.split('\n')).toContain(
      'completed: vitest.config.ts, mutator.config.ts, ROADMAP.md, README.md, README.ja.md, issues',
    );
    expect(result.errors).toMatch(
      /failed: starter\/product-ready\/\.starter: .*(?:EACCES|EPERM|permission denied)/u,
    );
    expect(existsSync(join(root, STARTER_AT))).toBe(true);
    expect(existsSync(join(root, RECORDS_DIR))).toBe(false);
    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe(ROADMAP_SKELETON_TEXT);
  });
});

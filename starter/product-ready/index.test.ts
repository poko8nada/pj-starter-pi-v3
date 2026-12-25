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
import { fakeRoot, writeFile } from '../../tooling/test-support/file-tree.fixture.ts';
import { main } from './index.ts';
import {
  MUTATOR_CONFIG_TEXT,
  ONLY_FLAG,
  RUN_FLAG,
  VITEST_CONFIG_TEXT,
  issueAt,
} from './product-ready.fixture.ts';

const INDEX = join(process.cwd(), 'starter', 'product-ready', 'index.ts');
const RULES = join(process.cwd(), 'rules');
const VITEST_CONFIG_AT = 'vitest.config.ts';
const MUTATOR_CONFIG_AT = 'mutator.config.ts';
const RECORDS_DIR = 'issue/records';
const STARTER_AT = 'starter/product-ready/.starter';
const STARTER_DIR = 'starter/product-ready';
const ISSUES_LINE = 'issues: the whole issue records will be removed.';
const REPLACE_DETAIL = 'these files will be replaced from rules/ templates.';
const RULE_FILES = ['roadmap.md', 'readme.format.md'];
const SYNC_CONFIG = '{"starter":"custom","pull":["custom"],"push":[]}\n';

type RunOut = { readonly status: number; readonly output: string; readonly errors: string };
type Tree = { readonly root: string };
type Targets = {
  readonly roadmap: string;
  readonly definition: string;
  readonly readme: string;
  readonly readmeJa: string;
};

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

const KNOWN_ROADMAP = ['# Roadmap', '', '| No | Ver | issue | priority | title |'].join('\n');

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

function makeTree(): Tree {
  const root = fakeRoot();
  const records: readonly (readonly [string, string])[] = [
    ['01not_yet', '261130_CIM_01'],
    ['10wip', '261130_CIM_02'],
    ['20in_review', '261130_CIM_03'],
    ['30done', '261130_CIM_04'],
    ['40pending', '261130_CIM_05'],
    ['99archive', '261130_CIM_06'],
  ];
  for (const [state, name] of records) {
    writeFile(root, join(RECORDS_DIR, state, `${name}.md`), '記録の本文\n');
  }
  mkdirSync(join(root, RECORDS_DIR, 'empty'), { recursive: true });
  writeFile(root, join(RECORDS_DIR, 'note.txt'), 'issue 以外のファイル\n');
  writeFile(root, join('issue', 'management', 'index.ts'), 'export {};\n');
  writeFile(root, join('issue', 'mutation-check', 'index.ts'), 'export {};\n');
  writeFile(root, 'custom.txt', '記録領域の外の独自ファイル\n');
  writeFile(root, 'starter/config/sync.json', SYNC_CONFIG);
  writeFile(root, STARTER_AT, '');
  writeFile(root, VITEST_CONFIG_AT, VITEST_CONFIG_TEXT);
  writeFile(root, MUTATOR_CONFIG_AT, MUTATOR_CONFIG_TEXT);
  writeReplaceTargets(root);
  return { root };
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

function readTargets(root: string): Targets {
  return {
    roadmap: readFileSync(join(root, 'ROADMAP.md'), 'utf8'),
    definition: readFileSync(join(root, 'DEFINITION.md'), 'utf8'),
    readme: readFileSync(join(root, 'README.md'), 'utf8'),
    readmeJa: readFileSync(join(root, 'README.ja.md'), 'utf8'),
  };
}

function defaultBullets(text: string): readonly string[] {
  const lines = text.split('\n');
  const index = lines.findIndex((line) => line === '### Default');
  if (index === -1) {
    return [];
  }
  const rest = lines.slice(index + 1);
  const next = rest.findIndex((line) => line.startsWith('## '));
  const section = next === -1 ? rest : rest.slice(0, next);
  return section.filter((line) => line.startsWith('- '));
}

function withCustomSettings(): { readonly vitest: string; readonly mutator: string } {
  return {
    vitest: VITEST_CONFIG_TEXT.replace(
      "const verbose = process.env.TEST_VERBOSE === '1';",
      "const verbose = process.env.TEST_VERBOSE === '1'; // keep custom comment",
    ),
    mutator: MUTATOR_CONFIG_TEXT.replace(
      "  '**/*.config.*',",
      "  '**/*.config.*',\n  'custom/**',",
    ),
  };
}

function runPreflightFailure(setup: (root: string) => void, pattern: RegExp): void {
  const { root } = makeTree();
  setup(root);
  const before = snapTree(root);
  const result = run(root, [RUN_FLAG]);
  expect(result.status).toBe(1);
  expect(result.output).toBe('');
  expect(result.errors.trim().split('\n')).toHaveLength(1);
  expect(result.errors).toMatch(pattern);
  expect(snapTree(root)).toEqual(before);
}

function canCheckPermissions(): boolean {
  return !(typeof process.getuid === 'function' && process.getuid() === 0);
}

describe('product-ready permission and display', () => {
  const MISSING_CASES: readonly (readonly [string, readonly string[]])[] = [
    ['予定表示', []],
    ['実行', [RUN_FLAG]],
  ];

  it.each(MISSING_CASES)(
    '(error) .starterがなく移行対象が揃っている → %sは終了コード1で拒否しツリーを変えない',
    (_name, args) => {
      const { root } = makeTree();
      rmSync(join(root, STARTER_AT));
      const before = snapTree(root);
      const result = run(root, args);
      expect(result.status).toBe(1);
      expect(result.errors).toContain('no migration permission');
      expect(snapTree(root)).toEqual(before);
    },
  );

  const NOT_FILE_CASES: readonly (readonly [string, (root: string) => void])[] = [
    [
      'ディレクトリ',
      (root) => {
        rmSync(join(root, STARTER_AT));
        mkdirSync(join(root, STARTER_AT), { recursive: true });
      },
    ],
    [
      'リンク',
      (root) => {
        rmSync(join(root, STARTER_AT));
        const target = writeFile(root, 'permission-target.txt', '通常ファイル\n');
        symlinkSync(target, join(root, STARTER_AT));
      },
    ],
  ];

  it.each(NOT_FILE_CASES)(
    '(error) .starterが%s → リンク先が通常ファイルでも許可せず変更しない',
    (_name, setup) => {
      const { root } = makeTree();
      setup(root);
      const before = snapTree(root);
      const result = run(root, [RUN_FLAG]);
      expect(result.status).toBe(1);
      expect(result.errors).toContain('not a regular file');
      expect(snapTree(root)).toEqual(before);
    },
  );

  it('(error) .starterの状態を取得できない → 許可を確認できないままファイルを変更しない', () => {
    const { root } = makeTree();
    rmSync(join(root, STARTER_DIR), { recursive: true, force: true });
    writeFile(root, STARTER_DIR, 'not a directory\n');
    const before = snapTree(root);
    const result = run(root, [RUN_FLAG]);
    expect(result.status).toBe(1);
    expect(result.errors).toContain('cannot check migration permission');
    expect(snapTree(root)).toEqual(before);
  });

  it('(boundary) 通常ファイルの.starterに内容がある → dry-runの表示だけでツリー全体が実行前と一致する', () => {
    const { root } = makeTree();
    writeFile(root, STARTER_AT, '移行許可の内容\n');
    const before = snapTree(root);
    const result = run(root, []);
    expect(result.status).toBe(0);
    expect(result.output).toContain('product:ready — dry run. Add --run to apply.');
    expect(result.output).toContain('settings: vitest.config.ts, mutator.config.ts');
    expect(result.output).toContain(`permission: ${STARTER_AT} will be removed after migration`);
    expect(result.output).toContain(ISSUES_LINE);
    expect(result.output).toContain(`replace (3): ${REPLACE_DETAIL}`);
    expect(result.output).toContain(
      `headings: README headings to fill: ${SOURCE_HEADINGS.join(', ')}`,
    );
    expect(result.output).not.toContain('DEFINITION.md');
    expect(snapTree(root)).toEqual(before);
  });

  it('(happy) --only issuesのdry-run → 記録の削除予定だけを示し、READMEの見出しを表示しない', () => {
    const { root } = makeTree();
    const result = run(root, [ONLY_FLAG, 'issues']);
    expect(result.status).toBe(0);
    expect(result.output).toContain(ISSUES_LINE);
    expect(result.output).toContain('settings: vitest.config.ts, mutator.config.ts');
    expect(result.output).not.toContain('replace (');
    expect(result.output).not.toContain('headings:');
  });

  it('(error) --runと未知のオプションを併記する → 初期化を始めずに拒否する', () => {
    const { root } = makeTree();
    const before = snapTree(root);
    const result = run(root, [RUN_FLAG, '--bogus']);
    expect(result.status).toBe(1);
    expect(result.output).toBe('');
    expect(result.errors.trim()).toBe('unknown argument: --bogus');
    expect(snapTree(root)).toEqual(before);
  });
});

describe('product-ready run', () => {
  it('(happy) 記録と文書の両方を移行する → Vitest・Mutator・文書・記録・移行許可の順に完了し、DEFINITIONと同期設定を保つ', () => {
    const { root } = makeTree();
    const custom = withCustomSettings();
    writeFile(root, VITEST_CONFIG_AT, custom.vitest);
    writeFile(root, MUTATOR_CONFIG_AT, custom.mutator);
    const before = readTargets(root);
    const result = run(root, [RUN_FLAG]);
    expect(result.status).toBe(0);
    expect(result.output).toContain('product:ready — applying.');
    expect(result.output).toContain(
      `completed: vitest.config.ts, mutator.config.ts, ROADMAP.md, README.md, README.ja.md, issues, ${STARTER_AT}`,
    );
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
    expect(existsSync(join(root, RECORDS_DIR))).toBe(false);
    expect(existsSync(join(root, 'issue', 'management', 'index.ts'))).toBe(true);
    expect(existsSync(join(root, 'issue', 'mutation-check', 'index.ts'))).toBe(true);
    expect(existsSync(join(root, 'custom.txt'))).toBe(true);
    expect(readFileSync(join(root, 'starter', 'config', 'sync.json'), 'utf8')).toBe(SYNC_CONFIG);
    expect(readTargets(root).definition).toBe(before.definition);
    const vitest = readFileSync(join(root, VITEST_CONFIG_AT), 'utf8');
    expect(vitest).not.toContain('HARNESS_TESTS');
    expect(vitest).not.toContain("name: 'harness'");
    expect(vitest).not.toContain("name: 'pi'");
    expect(vitest).toContain("name: 'root'");
    expect(vitest).toContain('restoreMocks: true');
    expect(vitest).toContain('// keep custom comment');
    const mutator = readFileSync(join(root, MUTATOR_CONFIG_AT), 'utf8');
    expect(mutator).not.toContain('product-ready: 開発基盤の除外');
    for (const glob of [
      '.pi/**',
      'tooling/**',
      'starter/**',
      'issue/management/**',
      'issue/mutation-check/**',
    ]) {
      expect(mutator).toContain(`  '${glob}',`);
    }
    expect(mutator).toContain("  'custom/**',");
  });

  it('(happy) --run → 日英READMEが共通テンプレートの構成に置き換わる', () => {
    const { root } = makeTree();
    const result = run(root, [RUN_FLAG]);
    expect(result.status).toBe(0);
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    const readmeJa = readFileSync(join(root, 'README.ja.md'), 'utf8');
    for (const text of [readme, readmeJa]) {
      expect(text).toContain('## What is in it');
      expect(text).not.toContain('old');
      const what = text.indexOf('## What is in it');
      const product = text.indexOf('### Product');
      const fallback = text.indexOf('### Default');
      expect(what).toBeGreaterThanOrEqual(0);
      expect(product).toBeGreaterThan(what);
      expect(fallback).toBeGreaterThan(product);
    }
    expect(readmeJa.split('\n')[0]).toBe(readme.split('\n')[0]);
  });

  it('(happy) --run → 既存READMEの説明が英語と日本語それぞれのDefaultに順に引き継がれる', () => {
    const { root } = makeTree();
    const result = run(root, [RUN_FLAG]);
    expect(result.status).toBe(0);
    expect(defaultBullets(readFileSync(join(root, 'README.md'), 'utf8'))).toEqual(
      SOURCE_HEADINGS.map((heading, index) => `- ${heading}: ${SOURCE_PARAGRAPHS_EN[index]}`),
    );
    expect(defaultBullets(readFileSync(join(root, 'README.ja.md'), 'utf8'))).toEqual(
      SOURCE_HEADINGS.map((heading, index) => `- ${heading}: ${SOURCE_PARAGRAPHS_JA[index]}`),
    );
  });

  it('(happy) 別の見出しの下にもコードブロックがあるテンプレート → 指定したSkeletonの本文で全文が置き換わる', () => {
    const { root } = makeTree();
    writeFile(root, join('rules', 'roadmap.md'), roadmapTemplateWithOtherBlock());
    const result = run(root, [RUN_FLAG]);
    expect(result.status).toBe(0);
    expect(readFileSync(join(root, 'ROADMAP.md'), 'utf8')).toBe(`${KNOWN_ROADMAP}\n`);
  });

  it('(happy) --only issues で対象外の文書テンプレートが壊れている → 記録専用領域全体だけを削除し、文書と実装を変えない', () => {
    const { root } = makeTree();
    const beforeTargets = readTargets(root);
    const management = readFileSync(join(root, 'issue', 'management', 'index.ts'), 'utf8');
    const mutation = readFileSync(join(root, 'issue', 'mutation-check', 'index.ts'), 'utf8');
    const custom = readFileSync(join(root, 'custom.txt'), 'utf8');
    writeFile(root, join('rules', 'readme.format.md'), 'broken template\n');
    const result = run(root, [RUN_FLAG, ONLY_FLAG, 'issues']);
    expect(result.status).toBe(0);
    expect(existsSync(join(root, RECORDS_DIR))).toBe(false);
    expect(readFileSync(join(root, 'issue', 'management', 'index.ts'), 'utf8')).toBe(management);
    expect(readFileSync(join(root, 'issue', 'mutation-check', 'index.ts'), 'utf8')).toBe(mutation);
    expect(readFileSync(join(root, 'custom.txt'), 'utf8')).toBe(custom);
    expect(readTargets(root)).toEqual(beforeTargets);
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
  });

  it('(happy) --only replace → 文書だけを置き換え、記録領域とDEFINITION.mdは変えない', () => {
    const { root } = makeTree();
    const recordsBefore = snapTree(join(root, RECORDS_DIR));
    const before = readTargets(root);
    const result = run(root, [RUN_FLAG, ONLY_FLAG, 'replace']);
    expect(result.status).toBe(0);
    expect(snapTree(join(root, RECORDS_DIR))).toEqual(recordsBefore);
    const after = readTargets(root);
    expect(after.definition).toBe(before.definition);
    expect(after.roadmap).not.toBe(before.roadmap);
    expect(after.readme).not.toBe(before.readme);
    expect(after.readmeJa).not.toBe(before.readmeJa);
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
  });

  it('(empty) --only replace で置換対象の文書がすべて存在しない → 文書を作成せずに移行できる', () => {
    const { root } = makeTree();
    for (const name of ['ROADMAP.md', 'README.md', 'README.ja.md']) {
      rmSync(join(root, name));
    }
    const result = run(root, [RUN_FLAG, ONLY_FLAG, 'replace']);
    expect(result.status).toBe(0);
    for (const name of ['ROADMAP.md', 'README.md', 'README.ja.md']) {
      expect(existsSync(join(root, name))).toBe(false);
    }
    expect(readFileSync(join(root, MUTATOR_CONFIG_AT), 'utf8')).toContain("  'tooling/**',");
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
  });

  it('(happy) 記録領域が未作成で --only issues → 移行処理本体を残して移行許可だけが取り除かれる', () => {
    const { root } = makeTree();
    rmSync(join(root, RECORDS_DIR), { recursive: true, force: true });
    writeFile(root, 'starter/product-ready/body.ts', '移行処理の本体\n');
    const result = run(root, [RUN_FLAG, ONLY_FLAG, 'issues']);
    expect(result.status).toBe(0);
    expect(existsSync(join(root, 'starter', 'product-ready', 'body.ts'))).toBe(true);
    expect(existsSync(join(root, STARTER_AT))).toBe(false);
    expect(existsSync(join(root, RECORDS_DIR))).toBe(false);
  });
});

describe('product-ready preflight failures', () => {
  const TEMPLATE_FAILURES: readonly (readonly [string, (root: string) => void, RegExp])[] = [
    [
      'テンプレートのファイルが無い',
      (root) => {
        rmSync(join(root, 'rules', 'roadmap.md'));
      },
      /no skeleton file/,
    ],
    [
      'テンプレートから指定の本文を取得できない',
      (root) => {
        writeFile(
          root,
          join('rules', 'roadmap.md'),
          '# Roadmap format\n\n## Skeleton\n\nno fence\n',
        );
      },
      /no block under ## Skeleton/,
    ],
    [
      'READMEにWhat is in itがない',
      (root) => {
        writeFile(root, 'README.md', brokenReadme('no-section'));
      },
      /no such heading: ## What is in it/,
    ],
    [
      'READMEの対象見出しに説明段落がない',
      (root) => {
        writeFile(root, 'README.md', brokenReadme('missing-paragraph'));
      },
      /no paragraph under ### Agent/,
    ],
    [
      'READMEの対象見出しが1件しかない',
      (root) => {
        writeFile(root, 'README.md', brokenReadme('one-heading'));
      },
      /not enough headings under ## What is in it/,
    ],
  ];

  it.each(TEMPLATE_FAILURES)(
    '(error) %s → 初期化前に報告し何も変更しない',
    (_name, setup, pattern) => {
      runPreflightFailure(setup, pattern);
    },
  );

  it('(error) 一方の検査設定が欠落している → 正常な設定も含めすべての対象が未変更のまま残る', () => {
    runPreflightFailure((root) => {
      rmSync(join(root, MUTATOR_CONFIG_AT));
    }, /mutator\.config\.ts/);
  });

  it('(error) 一方の検査設定を読み取れない → 正常な設定も含めすべての対象が未変更のまま残る', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const { root } = makeTree();
    const before = snapTree(root);
    chmodSync(join(root, VITEST_CONFIG_AT), 0o000);
    try {
      const result = run(root, [RUN_FLAG]);
      expect(result.status).toBe(1);
      expect(result.errors).toContain('cannot read vitest.config.ts');
    } finally {
      chmodSync(join(root, VITEST_CONFIG_AT), 0o644);
    }
    expect(snapTree(root)).toEqual(before);
  });

  it('(error) 検査設定に移行用コメントが欠けている → 何も変更しない', () => {
    runPreflightFailure((root) => {
      writeFile(
        root,
        MUTATOR_CONFIG_AT,
        MUTATOR_CONFIG_TEXT.replace('  // product-ready: 開発基盤の除外\n', ''),
      );
    }, /mutator\.config\.ts: missing migration marker/);
  });
});

describe('product-ready apply failures', () => {
  it('(error) 最初の検査設定の保存に失敗する → 次の設定以降の変更に進まない', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const { root } = makeTree();
    const before = snapTree(root);
    chmodSync(join(root, VITEST_CONFIG_AT), 0o444);
    try {
      const result = run(root, [RUN_FLAG]);
      expect(result.status).toBe(1);
      expect(result.errors).toContain('completed: none');
      expect(result.errors).toContain('failed: vitest.config.ts:');
    } finally {
      chmodSync(join(root, VITEST_CONFIG_AT), 0o644);
    }
    expect(snapTree(root)).toEqual(before);
  });

  it('(error) Vitest設定の保存後にMutator設定の保存が失敗する → 文書と記録の初期化を開始しない', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const { root } = makeTree();
    const vitestBefore = readFileSync(join(root, VITEST_CONFIG_AT), 'utf8');
    const docsBefore = readTargets(root);
    const recordsBefore = snapTree(join(root, RECORDS_DIR));
    chmodSync(join(root, MUTATOR_CONFIG_AT), 0o444);
    try {
      const result = run(root, [RUN_FLAG]);
      expect(result.status).toBe(1);
      expect(result.errors).toContain('completed: vitest.config.ts');
      expect(result.errors).toContain('failed: mutator.config.ts:');
      expect(readFileSync(join(root, VITEST_CONFIG_AT), 'utf8')).not.toBe(vitestBefore);
      expect(readTargets(root)).toEqual(docsBefore);
      expect(snapTree(join(root, RECORDS_DIR))).toEqual(recordsBefore);
      expect(existsSync(join(root, STARTER_AT))).toBe(true);
    } finally {
      chmodSync(join(root, MUTATOR_CONFIG_AT), 0o644);
    }
  });

  it('(error) 検査設定の変更後に文書の保存が失敗する → 記録領域が維持される', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const { root } = makeTree();
    const recordsBefore = snapTree(join(root, RECORDS_DIR));
    chmodSync(join(root, 'README.md'), 0o444);
    try {
      const result = run(root, [RUN_FLAG]);
      expect(result.status).toBe(1);
      expect(result.errors).toContain('completed: vitest.config.ts, mutator.config.ts, ROADMAP.md');
      expect(result.errors).toContain('failed: README.md:');
      expect(snapTree(join(root, RECORDS_DIR))).toEqual(recordsBefore);
      expect(existsSync(join(root, STARTER_AT))).toBe(true);
    } finally {
      chmodSync(join(root, 'README.md'), 0o644);
    }
  });

  it('(error) 記録の初期化中に失敗する → 移行許可ファイルは削除されない', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const { root } = makeTree();
    chmodSync(join(root, RECORDS_DIR), 0o500);
    try {
      const result = run(root, [RUN_FLAG]);
      expect(result.status).toBe(1);
      expect(result.errors).toContain('failed: issues:');
      expect(existsSync(join(root, STARTER_AT))).toBe(true);
    } finally {
      chmodSync(join(root, RECORDS_DIR), 0o700);
    }
  });

  it('(error) 最後の移行許可ファイルの削除に失敗する → 移行完了とせず終了コード1を返す', () => {
    if (!canCheckPermissions()) {
      return;
    }
    const { root } = makeTree();
    chmodSync(join(root, STARTER_DIR), 0o500);
    try {
      const result = run(root, [RUN_FLAG]);
      expect(result.status).toBe(1);
      expect(result.errors).toContain(
        'completed: vitest.config.ts, mutator.config.ts, ROADMAP.md, README.md, README.ja.md, issues',
      );
      expect(result.errors).toContain(`failed: ${STARTER_AT}:`);
      expect(existsSync(join(root, STARTER_AT))).toBe(true);
    } finally {
      chmodSync(join(root, STARTER_DIR), 0o700);
    }
  });

  it('(error) 一度移行を完了した後に再実行する → 終了コード1で拒否し対象を変えない', () => {
    const { root } = makeTree();
    expect(run(root, [RUN_FLAG]).status).toBe(0);
    const before = snapTree(root);
    const second = run(root, [RUN_FLAG]);
    expect(second.status).toBe(1);
    expect(second.output).toBe('');
    expect(second.errors.trim().split('\n')).toHaveLength(1);
    expect(second.errors).toContain('no migration permission');
    expect(snapTree(root)).toEqual(before);
  });

  it('(error) 移行後に新しい記録と文書を作成して再実行する → 移行後の記録と文書は変更されない', () => {
    const { root } = makeTree();
    expect(run(root, [RUN_FLAG]).status).toBe(0);
    writeFile(root, join(issueAt('01not_yet'), '261231_NEW_01.md'), '新しい記録\n');
    writeFile(root, 'README.md', '# 新しい文書\n');
    const before = snapTree(root);
    const second = run(root, [RUN_FLAG]);
    expect(second.status).toBe(1);
    expect(second.output).toBe('');
    expect(second.errors.trim().split('\n')).toHaveLength(1);
    expect(snapTree(root)).toEqual(before);
  });
});

describe('product-ready entry', () => {
  it('(happy) モジュールを読み込むだけ → 終了コードを変えない', async () => {
    const before = process.exitCode;
    vi.resetModules();
    await import('./index.ts');
    expect(process.exitCode).toBe(before);
  });

  it('(happy) ルートを省略する → 現在の作業ディレクトリで実行する', () => {
    const { root } = makeTree();
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
    const output: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => {
      output.push(values.map(String).join(' '));
    });
    try {
      expect(main([])).toBe(0);
      expect(output.join('\n')).toContain('product:ready — dry run.');
    } finally {
      log.mockRestore();
      cwd.mockRestore();
    }
  });

  it('(happy) CLIとして起動する → 引数エラーを標準エラーに出して終了コード1になる', () => {
    const { root } = makeTree();
    const result = spawnSync('node', [INDEX, '--bogus'], { cwd: root, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown argument: --bogus');
    expect(result.stdout).toBe('');
  });
});

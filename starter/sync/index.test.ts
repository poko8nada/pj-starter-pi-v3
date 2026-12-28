/**
 * `starter/sync/index.ts` の入口を通しで試す。
 *
 * 一時プロジェクトと一時スターターを作り、ルートを渡して `main` を直接呼ぶ。
 * 表示の細部は `display/index.test.ts`、収集と検証は `collect/index.test.ts` で確かめる。
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fakeRoot, writeFile } from '../../tooling/test-support/file-tree.fixture.ts';
import { readSyncConfig } from './collect/index.ts';
import { main } from './index.ts';
import { installLine, pullLine, pushLine, sameLine, writeSyncConfig } from './sync.fixture.ts';

const CLI = join(process.cwd(), 'starter', 'sync', 'index.ts');

interface RunResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

interface Pair {
  readonly product: string;
  readonly origin: string;
}

const DEFAULT_FILES: readonly (readonly [string, string])[] = [
  ['.pi/extensions/example/index.ts', 'extension\n'],
  ['.pi/skills/work/SKILL.md', 'skill\n'],
  ['.pi/package.json', '{}\n'],
  ['.pi/test-support/settings.fixture.ts', 'fixture\n'],
  ['.pi/config/assistant.json', '{"source":"starter"}\n'],
  ['tooling/test-support/helper.fixture.ts', 'helper\n'],
  ['starter/keep.txt', 'keep\n'],
  ['issue/management/index.ts', 'management\n'],
  ['issue/mutation-check/index.ts', 'mutation\n'],
  ['rules/work.rules.md', 'rules\n'],
];

/** 既定6領域の共有Fixtureと、それを参照するテストの組 */
function domainFixtureFiles(): readonly (readonly [string, string])[] {
  return [
    ['.pi/test-support/shared.fixture.ts', 'export const shared = true;\n'],
    ['.pi/extensions/example/index.test.ts', "import '../../test-support/shared.fixture.ts';\n"],
    ['tooling/test-support/shared.fixture.ts', 'export const shared = true;\n'],
    ['tooling/vitest/index.test.ts', "import '../test-support/shared.fixture.ts';\n"],
    ['starter/test-support/shared.fixture.ts', 'export const shared = true;\n'],
    ['starter/sync/index.test.ts', "import '../test-support/shared.fixture.ts';\n"],
    ['issue/management/shared.fixture.ts', 'export const shared = true;\n'],
    ['issue/management/content/index.test.ts', "import '../shared.fixture.ts';\n"],
    ['issue/mutation-check/shared.fixture.ts', 'export const shared = true;\n'],
    ['issue/mutation-check/index.test.ts', "import './shared.fixture.ts';\n"],
    ['rules/shared.fixture.ts', 'export const shared = true;\n'],
    ['rules/check.test.ts', "import './shared.fixture.ts';\n"],
  ];
}

function runCli(cwd: string, args: readonly string[]): RunResult {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((...values: unknown[]) => {
    stdout.push(values.map(String).join(' '));
  });
  const error = vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => {
    stderr.push(values.map(String).join(' '));
  });
  try {
    return { status: main(args, cwd, cwd), stdout: stdout.join('\n'), stderr: stderr.join('\n') };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

function pair(): Pair {
  return { product: fakeRoot(), origin: fakeRoot() };
}

function writeConfig(
  product: string,
  origin: string,
  pull: readonly string[],
  push: readonly string[],
): void {
  writeSyncConfig(product, { starter: origin, pull, push });
}

function defaultTargets(): { readonly pull: readonly string[]; readonly push: readonly string[] } {
  const config = readSyncConfig(process.cwd());
  return { pull: config.pull, push: config.push };
}

function seedDefault(root: string): void {
  for (const [rel, content] of DEFAULT_FILES) {
    writeFile(root, rel, content);
  }
}

function snapshotTree(root: string, prefix = ''): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      Object.assign(snapshot, snapshotTree(root, rel));
    } else if (entry.isFile()) {
      snapshot[rel] = readFileSync(join(root, rel), 'utf8');
    }
  }
  return snapshot;
}

function prepareFailurePair(): {
  readonly product: string;
  readonly origin: string;
  readonly readonlyDir: string;
} {
  const { product, origin } = pair();
  writeFile(origin, '.pi/package.json', '{"name":"x"}\n');
  writeFile(origin, 'tooling/a.txt', 'A\n');
  writeFile(origin, 'tooling/dir/b.txt', 'B\n');
  const readonlyDir = join(product, 'tooling', 'dir');
  mkdirSync(readonlyDir, { recursive: true });
  chmodSync(readonlyDir, 0o555);
  writeConfig(product, origin, ['.pi/package.json', 'tooling'], []);
  return { product, origin, readonlyDir };
}

function preparePushFailurePair(): {
  readonly product: string;
  readonly origin: string;
  readonly readonlyDir: string;
} {
  const { product, origin } = pair();
  writeFile(product, '.pi/package.json', '{"name":"x"}\n');
  writeFile(product, 'tooling/a.txt', 'A\n');
  writeFile(product, 'tooling/dir/b.txt', 'B\n');
  const readonlyDir = join(origin, 'tooling', 'dir');
  mkdirSync(readonlyDir, { recursive: true });
  chmodSync(readonlyDir, 0o555);
  writeConfig(product, origin, [], ['.pi/package.json', 'tooling']);
  return { product, origin, readonlyDir };
}

describe('starter sync CLI errors', () => {
  it('(error) 方向を指定していない → 方向の指定漏れを理由に異常終了する', () => {
    const { product, origin } = pair();
    writeConfig(product, origin, [], []);
    const result = runCli(product, []);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('missing direction');
  });

  it('(error) 未知のオプションがある → 不明な引数として異常終了する', () => {
    const { product, origin } = pair();
    writeConfig(product, origin, [], []);
    const result = runCli(product, ['--bad']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown argument: --bad');
  });

  it('(error) 余分な位置引数がある → 不明な引数として異常終了する', () => {
    const { product, origin } = pair();
    writeConfig(product, origin, [], []);
    const result = runCli(product, ['pull', 'extra']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown argument: extra');
  });

  it('(error) 未知の方向を指定した → 不明な方向として異常終了する', () => {
    const { product, origin } = pair();
    writeConfig(product, origin, [], []);
    const result = runCli(product, ['sync']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown direction: sync');
  });

  it('(error) 同期相手が存在しない → 存在しない場所を示して異常終了する', () => {
    const { product } = pair();
    const missing = join(product, 'no-such-starter');
    writeSyncConfig(product, { starter: missing, pull: [], push: [] });
    const result = runCli(product, ['pull']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(missing);
  });

  it('(error) 実行しない方向に不正なパス指定がある → 設定全体の不備としてコピー前に停止する', () => {
    const { product, origin } = pair();
    writeFile(origin, 'tooling/a.ts', 'new\n');
    writeFile(product, 'tooling/a.ts', 'old\n');
    writeConfig(product, origin, ['tooling'], ['../bad']);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('parent directory');
    expect(readFileSync(join(product, 'tooling/a.ts'), 'utf8')).toBe('old\n');
  });

  it('(error) 同期禁止の直接指定が通常の変更に混ざる → 予定表示と実行を拒否し通常の差分も適用されない', () => {
    const { product, origin } = pair();
    writeFile(origin, 'tooling/a.ts', 'new\n');
    writeConfig(product, origin, ['tooling', 'starter/config/sync.json'], []);
    const dry = runCli(product, ['pull']);
    expect(dry.status).toBe(1);
    expect(dry.stderr).toContain('protected');
    const run = runCli(product, ['pull', '--run']);
    expect(run.status).toBe(1);
    expect(existsSync(join(product, 'tooling/a.ts'))).toBe(false);
  });
});

describe('starter sync direction and roots', () => {
  it('(happy) 同期相手が自身と同じである → sameを示して正常終了する', () => {
    const product = fakeRoot();
    writeSyncConfig(product, { starter: product, pull: [], push: [] });
    const result = runCli(product, ['pull']);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(sameLine(product));
  });

  it('(empty) pullは空配列でpushには一致する対象がある → 逆方向の対象を使わず変更なしで正常終了する', () => {
    const { product, origin } = pair();
    writeFile(origin, 'tooling/a.ts', 'new\n');
    writeConfig(product, origin, [], ['tooling']);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('copy: none');
    expect(existsSync(join(product, 'tooling/a.ts'))).toBe(false);
  });

  it('(happy) pullとpushで異なる対象が指定されている → pullはpushだけの対象に影響されずpullの範囲だけを取り込む', () => {
    const { product, origin } = pair();
    writeFile(origin, 'pull-only.txt', 'origin pull\n');
    writeFile(product, 'pull-only.txt', 'product pull\n');
    writeFile(origin, 'push-only.txt', 'origin push\n');
    writeFile(product, 'push-only.txt', 'product push\n');
    writeConfig(product, origin, ['pull-only.txt'], ['push-only.txt']);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(readFileSync(join(product, 'pull-only.txt'), 'utf8')).toBe('origin pull\n');
    expect(readFileSync(join(product, 'push-only.txt'), 'utf8')).toBe('product push\n');
  });

  it('(happy) pullとpushで異なる対象が指定されている → pushはpullだけの対象に影響されずpushの範囲だけを書き戻す', () => {
    const { product, origin } = pair();
    writeFile(origin, 'pull-only.txt', 'origin pull\n');
    writeFile(product, 'pull-only.txt', 'product pull\n');
    writeFile(origin, 'push-only.txt', 'origin push\n');
    writeFile(product, 'push-only.txt', 'product push\n');
    writeConfig(product, origin, ['pull-only.txt'], ['push-only.txt']);
    const result = runCli(product, ['push', '--run']);
    expect(result.status).toBe(0);
    expect(readFileSync(join(origin, 'push-only.txt'), 'utf8')).toBe('product push\n');
    expect(readFileSync(join(origin, 'pull-only.txt'), 'utf8')).toBe('origin pull\n');
  });

  it('(happy) 同期元に指定した空ディレクトリがある → 不足とは扱わず正常終了する', () => {
    const { product, origin } = pair();
    mkdirSync(join(origin, 'tooling', 'empty'), { recursive: true });
    writeConfig(product, origin, ['tooling/empty'], []);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('copy: none');
    expect(result.stdout).not.toContain('copied');
  });

  it('(happy) 同期元に変更がある → --runなしでは同期先のツリーが変わらない', () => {
    const { product, origin } = pair();
    writeFile(origin, 'tooling/a.ts', 'new\n');
    writeFile(product, 'tooling/a.ts', 'old\n');
    writeConfig(product, origin, ['tooling'], []);
    const before = snapshotTree(product);
    const result = runCli(product, ['pull']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('copy (1):');
    expect(snapshotTree(product)).toEqual(before);
  });

  it('(empty) 両側の内容が一致する → コピー不要として正常終了する', () => {
    const { product, origin } = pair();
    writeFile(origin, 'tooling/a.ts', 'same\n');
    writeFile(product, 'tooling/a.ts', 'same\n');
    writeConfig(product, origin, ['tooling'], []);
    const result = runCli(product, ['pull']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('missing: none');
    expect(result.stdout).toContain('copy: none');
    expect(result.stdout).not.toContain('dry run');
  });
});

describe('starter sync protection and targets', () => {
  it('(happy) スターターに移行許可ファイルがありプロダクトにはない → プロダクトに移行許可ファイルが復活しない', () => {
    const { product, origin } = pair();
    writeFile(origin, 'starter/product-ready/.starter', 'marker\n');
    writeFile(origin, 'starter/product-ready/keep.txt', 'keep\n');
    writeConfig(product, origin, ['starter/product-ready'], []);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(existsSync(join(product, 'starter/product-ready/.starter'))).toBe(false);
    expect(readFileSync(join(product, 'starter/product-ready/keep.txt'), 'utf8')).toBe('keep\n');
  });

  it('(happy) 両側に異なるIssue記録がある → issue配下を両方向で一括指定しても記録が保たれる', () => {
    const { product, origin } = pair();
    writeFile(origin, 'issue/records/a.md', 'origin record\n');
    writeFile(origin, 'issue/management/tool.ts', 'origin tool\n');
    writeFile(product, 'issue/records/b.md', 'product record\n');
    writeFile(product, 'issue/management/tool.ts', 'product tool\n');
    writeConfig(product, origin, ['issue'], ['issue']);
    expect(runCli(product, ['pull', '--run']).status).toBe(0);
    expect(runCli(product, ['push', '--run']).status).toBe(0);
    expect(readFileSync(join(product, 'issue/records/b.md'), 'utf8')).toBe('product record\n');
    expect(readFileSync(join(origin, 'issue/records/a.md'), 'utf8')).toBe('origin record\n');
    expect(existsSync(join(product, 'issue/records/a.md'))).toBe(false);
    expect(existsSync(join(origin, 'issue/records/b.md'))).toBe(false);
  });

  it('(happy) スターターとプロダクトで同期相手や対象が異なる → スターター自身のsync.jsonが維持される', () => {
    const { product, origin } = pair();
    writeSyncConfig(origin, { starter: origin, pull: [], push: [] });
    writeConfig(product, origin, [], ['starter']);
    writeFile(product, 'starter/extra.txt', 'extra\n');
    const before = readFileSync(join(origin, 'starter/config/sync.json'), 'utf8');
    const result = runCli(product, ['push', '--run']);
    expect(result.status).toBe(0);
    expect(readFileSync(join(origin, 'starter/config/sync.json'), 'utf8')).toBe(before);
    expect(readFileSync(join(origin, 'starter/extra.txt'), 'utf8')).toBe('extra\n');
  });

  it('(happy) 設定の3領域に差分があり同期先assistantに独自キーがある → 既定pullで個別指定のassistantだけが置き換わりほか3設定は同期されない', () => {
    const { product, origin } = pair();
    seedDefault(origin);
    seedDefault(product);
    const targets = defaultTargets();
    writeFile(origin, '.pi/config/assistant.json', '{"source":"starter"}\n');
    writeFile(product, '.pi/config/assistant.json', '{"custom":true}\n');
    writeFile(origin, '.pi/config/preset.json', 'origin preset\n');
    writeFile(product, '.pi/config/preset.json', 'product preset\n');
    writeFile(origin, 'tooling/config/ja-check.json', 'origin ja\n');
    writeFile(product, 'tooling/config/ja-check.json', 'product ja\n');
    writeFile(origin, 'starter/config/other.json', 'origin other\n');
    writeFile(product, 'starter/config/other.json', 'product other\n');
    writeConfig(product, origin, targets.pull, targets.push);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(readFileSync(join(product, '.pi/config/assistant.json'), 'utf8')).toBe(
      '{"source":"starter"}\n',
    );
    expect(readFileSync(join(product, '.pi/config/preset.json'), 'utf8')).toBe('product preset\n');
    expect(readFileSync(join(product, 'tooling/config/ja-check.json'), 'utf8')).toBe(
      'product ja\n',
    );
    expect(readFileSync(join(product, 'starter/config/other.json'), 'utf8')).toBe(
      'product other\n',
    );
  });

  it('(happy) プロダクトのassistant.jsonを独自に変更した → pull対象から外すと独自設定が上書きされない', () => {
    const { product, origin } = pair();
    seedDefault(origin);
    seedDefault(product);
    const targets = defaultTargets();
    const pull = targets.pull.filter((rel) => rel !== '.pi/config/assistant.json');
    writeFile(origin, '.pi/extensions/extra/index.ts', 'extra\n');
    writeFile(product, '.pi/config/assistant.json', '{"custom":true}\n');
    writeConfig(product, origin, pull, targets.push);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(readFileSync(join(product, '.pi/config/assistant.json'), 'utf8')).toBe(
      '{"custom":true}\n',
    );
    expect(readFileSync(join(product, '.pi/extensions/extra/index.ts'), 'utf8')).toBe('extra\n');
  });

  it('(happy) 設定の3領域を変更した → 既定pushでスターター側のassistantを含む設定が維持される', () => {
    const { product, origin } = pair();
    seedDefault(origin);
    seedDefault(product);
    const targets = defaultTargets();
    writeFile(origin, '.pi/config/assistant.json', 'origin assistant\n');
    writeFile(product, '.pi/config/assistant.json', 'product assistant\n');
    writeFile(origin, 'tooling/config/ja-check.json', 'origin ja\n');
    writeFile(product, 'tooling/config/ja-check.json', 'product ja\n');
    writeFile(origin, 'starter/config/other.json', 'origin other\n');
    writeFile(product, 'starter/config/other.json', 'product other\n');
    writeFile(product, '.pi/extensions/extra/index.ts', 'product extra\n');
    writeConfig(product, origin, [], targets.push);
    const result = runCli(product, ['push', '--run']);
    expect(result.status).toBe(0);
    expect(readFileSync(join(origin, '.pi/config/assistant.json'), 'utf8')).toBe(
      'origin assistant\n',
    );
    expect(readFileSync(join(origin, 'tooling/config/ja-check.json'), 'utf8')).toBe('origin ja\n');
    expect(readFileSync(join(origin, 'starter/config/other.json'), 'utf8')).toBe('origin other\n');
    expect(readFileSync(join(origin, '.pi/extensions/extra/index.ts'), 'utf8')).toBe(
      'product extra\n',
    );
  });

  it('(happy) 初期提供のルート設定とプロダクト固有ファイルが異なる → 既定の両方向同期で各プロジェクトの設定とファイルが保たれる', () => {
    const { product, origin } = pair();
    seedDefault(origin);
    seedDefault(product);
    const targets = defaultTargets();
    const rootFiles = [
      'AGENTS.md',
      'lefthook.yaml',
      'tsconfig.json',
      '.oxlintrc.json',
      '.oxfmtrc.json',
      '.github/workflows/ci.yml',
      'package.json',
    ];
    for (const rel of rootFiles) {
      writeFile(origin, rel, `origin ${rel}\n`);
      writeFile(product, rel, `product ${rel}\n`);
    }
    writeFile(product, 'src/app.test.ts', 'product test\n');
    writeConfig(product, origin, targets.pull, targets.push);
    expect(runCli(product, ['pull', '--run']).status).toBe(0);
    expect(runCli(product, ['push', '--run']).status).toBe(0);
    for (const rel of rootFiles) {
      expect(readFileSync(join(origin, rel), 'utf8')).toBe(`origin ${rel}\n`);
      expect(readFileSync(join(product, rel), 'utf8')).toBe(`product ${rel}\n`);
    }
    expect(readFileSync(join(product, 'src/app.test.ts'), 'utf8')).toBe('product test\n');
  });

  it('(happy) 初期提供ファイルの一部を方向別に追加した → 追加した方向のファイルだけが同期される', () => {
    const { product, origin } = pair();
    seedDefault(origin);
    seedDefault(product);
    const targets = defaultTargets();
    writeFile(origin, 'AGENTS.md', 'origin agents\n');
    writeFile(product, 'AGENTS.md', 'product agents\n');
    writeFile(origin, 'lefthook.yaml', 'origin hook\n');
    writeFile(product, 'lefthook.yaml', 'product hook\n');
    writeConfig(
      product,
      origin,
      [...targets.pull, 'AGENTS.md'],
      [...targets.push, 'lefthook.yaml'],
    );
    expect(runCli(product, ['pull', '--run']).status).toBe(0);
    expect(readFileSync(join(product, 'AGENTS.md'), 'utf8')).toBe('origin agents\n');
    expect(readFileSync(join(origin, 'lefthook.yaml'), 'utf8')).toBe('origin hook\n');
    writeFile(product, 'AGENTS.md', 'product agents changed\n');
    writeFile(product, 'lefthook.yaml', 'product hook changed\n');
    expect(runCli(product, ['push', '--run']).status).toBe(0);
    expect(readFileSync(join(origin, 'AGENTS.md'), 'utf8')).toBe('origin agents\n');
    expect(readFileSync(join(origin, 'lefthook.yaml'), 'utf8')).toBe('product hook changed\n');
  });
});

describe('starter sync collection and safety', () => {
  it('(error) 同期元のリンク自体かリンク配下を直接指定する → リンク切れも含め比較前に拒否する', () => {
    const { product, origin } = pair();
    writeFile(origin, 'tooling/keep.txt', 'keep\n');
    writeFile(origin, 'real/child.txt', 'child\n');
    symlinkSync(join(origin, 'real'), join(origin, 'link'), 'dir');
    symlinkSync(join(origin, 'nowhere'), join(origin, 'broken'));
    for (const pattern of ['link', 'link/child.txt', 'broken']) {
      writeConfig(product, origin, ['tooling/keep.txt', pattern], []);
      const result = runCli(product, ['pull', '--run']);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('symbolic link');
      expect(existsSync(join(product, 'tooling/keep.txt'))).toBe(false);
    }
  });

  it('(error) コピー先の途中か末尾にリンクがありほかに差分がある → どのファイルも変更されない', () => {
    const endCase = pair();
    writeFile(endCase.product, 'tooling/target.txt', 'target\n');
    symlinkSync(
      join(endCase.product, 'tooling/target.txt'),
      join(endCase.product, 'tooling/file.txt'),
    );
    writeFile(endCase.origin, 'tooling/file.txt', 'new file\n');
    writeFile(endCase.origin, 'tooling/other.txt', 'new other\n');
    writeConfig(endCase.product, endCase.origin, ['tooling'], []);
    const endResult = runCli(endCase.product, ['pull', '--run']);
    expect(endResult.status).toBe(1);
    expect(endResult.stderr).toContain('symbolic link');
    expect(readFileSync(join(endCase.product, 'tooling/target.txt'), 'utf8')).toBe('target\n');
    expect(existsSync(join(endCase.product, 'tooling/other.txt'))).toBe(false);

    const midCase = pair();
    writeFile(midCase.product, 'real-dir/keep.txt', 'keep\n');
    mkdirSync(join(midCase.product, 'tooling'), { recursive: true });
    symlinkSync(join(midCase.product, 'real-dir'), join(midCase.product, 'tooling/dir'), 'dir');
    writeFile(midCase.origin, 'tooling/dir/file.txt', 'new file\n');
    writeFile(midCase.origin, 'tooling/other.txt', 'new other\n');
    writeConfig(midCase.product, midCase.origin, ['tooling'], []);
    const midResult = runCli(midCase.product, ['pull', '--run']);
    expect(midResult.status).toBe(1);
    expect(midResult.stderr).toContain('symbolic link');
    expect(readFileSync(join(midCase.product, 'real-dir/keep.txt'), 'utf8')).toBe('keep\n');
    expect(existsSync(join(midCase.product, 'tooling/other.txt'))).toBe(false);
  });

  it('(error) コピー先と同期元のファイル種別が衝突する → コピーを開始せず失敗する', () => {
    const fileVsDir = pair();
    mkdirSync(join(fileVsDir.product, 'tooling/conflict'), { recursive: true });
    writeFile(fileVsDir.origin, 'tooling/conflict', 'file\n');
    writeFile(fileVsDir.origin, 'tooling/other.txt', 'other\n');
    writeConfig(fileVsDir.product, fileVsDir.origin, ['tooling'], []);
    const fileResult = runCli(fileVsDir.product, ['pull', '--run']);
    expect(fileResult.status).toBe(1);
    expect(fileResult.stderr).toContain('conflict');
    expect(existsSync(join(fileVsDir.product, 'tooling/other.txt'))).toBe(false);

    const dirVsFile = pair();
    writeFile(dirVsFile.product, 'tooling/block', 'block\n');
    writeFile(dirVsFile.origin, 'tooling/block/child.txt', 'child\n');
    writeFile(dirVsFile.origin, 'tooling/other.txt', 'other\n');
    writeConfig(dirVsFile.product, dirVsFile.origin, ['tooling'], []);
    const dirResult = runCli(dirVsFile.product, ['pull', '--run']);
    expect(dirResult.status).toBe(1);
    expect(dirResult.stderr).toContain('conflict');
    expect(readFileSync(join(dirVsFile.product, 'tooling/block'), 'utf8')).toBe('block\n');
    expect(existsSync(join(dirVsFile.product, 'tooling/other.txt'))).toBe(false);
  });

  it('(error) 同期元または同期先のファイルを比較時に読めない → 差分とみなさずコピー前に中止する', () => {
    for (const side of ['source', 'dest'] as const) {
      const { product, origin } = pair();
      writeFile(origin, 'tooling/a.ts', 'new\n');
      writeFile(origin, 'tooling/b.ts', 'new b\n');
      writeFile(product, 'tooling/a.ts', 'old\n');
      const file = side === 'source' ? join(origin, 'tooling/a.ts') : join(product, 'tooling/a.ts');
      chmodSync(file, 0o000);
      try {
        const result = runCli(product, ['pull', '--run']);
        expect(result.status).toBe(1);
        expect(result.stderr).not.toBe('');
        expect(existsSync(join(product, 'tooling/b.ts'))).toBe(false);
      } finally {
        chmodSync(file, 0o644);
      }
    }
  });

  it('(happy) 同期先だけにファイルが存在する → 同期先固有のファイルは削除されない', () => {
    const { product, origin } = pair();
    writeFile(origin, 'tooling/a.txt', 'new\n');
    writeFile(product, 'tooling/a.txt', 'old\n');
    writeFile(product, 'tooling/extra.txt', 'extra\n');
    writeConfig(product, origin, ['tooling'], []);
    expect(runCli(product, ['pull', '--run']).status).toBe(0);
    expect(readFileSync(join(product, 'tooling/a.txt'), 'utf8')).toBe('new\n');
    expect(readFileSync(join(product, 'tooling/extra.txt'), 'utf8')).toBe('extra\n');
  });

  it('(error) 指定したファイルやディレクトリが同期元にない → dry-runと実行とも終了コード1になる', () => {
    const { product, origin } = pair();
    writeConfig(product, origin, ['tooling/missing.txt'], []);
    const dry = runCli(product, ['pull']);
    expect(dry.status).toBe(1);
    expect(dry.stdout).toContain('missing (1):');
    const run = runCli(product, ['pull', '--run']);
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('not copied:');
  });

  it('(boundary) 不足した指定とコピー可能な差分が混在する → コピー可能なファイルも更新されない', () => {
    const { product, origin } = pair();
    writeFile(origin, '.pi/package.json', '{"name":"x"}\n');
    writeFile(origin, 'tooling/a.ts', 'new\n');
    writeConfig(product, origin, ['.pi/package.json', 'tooling/a.ts', 'tooling/missing.txt'], []);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('missing (1):');
    expect(result.stdout).toContain('copy (2):');
    expect(result.stdout).toContain('not copied:');
    expect(result.stdout).not.toContain('pnpm install');
    expect(existsSync(join(product, '.pi/package.json'))).toBe(false);
    expect(existsSync(join(product, 'tooling/a.ts'))).toBe(false);
  });
});

describe('starter sync default targets and migration', () => {
  it('(happy) 既定6領域に共有Fixtureとそれを使うテストを含む新規ファイルがある → 同じ相対位置にすべて取り込まれる', () => {
    const { product, origin } = pair();
    seedDefault(origin);
    seedDefault(product);
    const targets = defaultTargets();
    const newFiles = domainFixtureFiles();
    for (const [rel, content] of newFiles) {
      writeFile(origin, rel, content);
    }
    writeConfig(product, origin, targets.pull, targets.push);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    for (const [rel, content] of newFiles) {
      expect(readFileSync(join(product, rel), 'utf8')).toBe(content);
    }
  });

  it('(happy) 既定6領域に同期テストと専用・共有Fixtureの変更がある → 同じ相対位置に書き戻される', () => {
    const { product, origin } = pair();
    seedDefault(origin);
    seedDefault(product);
    const targets = defaultTargets();
    const changedFiles = domainFixtureFiles();
    for (const [rel, content] of changedFiles) {
      writeFile(product, rel, `// product\n${content}`);
    }
    writeConfig(product, origin, targets.pull, targets.push);
    const result = runCli(product, ['push', '--run']);
    expect(result.status).toBe(0);
    for (const [rel, content] of changedFiles) {
      expect(readFileSync(join(origin, rel), 'utf8')).toBe(`// product\n${content}`);
    }
  });

  it('(happy) 既存プロダクトに新しい同期入口がない → プロダクト側の設定に従って入口を取り込める', () => {
    const { product, origin } = pair();
    writeFile(origin, 'starter/sync/index.ts', 'new entry\n');
    writeFile(origin, 'starter/keep.txt', 'keep\n');
    writeSyncConfig(origin, { starter: origin, pull: [], push: [] });
    writeConfig(product, origin, ['starter'], ['starter']);
    const before = readFileSync(join(product, 'starter/config/sync.json'), 'utf8');
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(readFileSync(join(product, 'starter/sync/index.ts'), 'utf8')).toBe('new entry\n');
    expect(readFileSync(join(product, 'starter/keep.txt'), 'utf8')).toBe('keep\n');
    expect(readFileSync(join(product, 'starter/config/sync.json'), 'utf8')).toBe(before);
  });

  it('(happy) 同期元に.pi/package.jsonがあるが差分はない → 存在するだけではインストールを案内しない', () => {
    const { product, origin } = pair();
    writeFile(origin, '.pi/package.json', '{"name":"x"}\n');
    writeFile(product, '.pi/package.json', '{"name":"x"}\n');
    writeConfig(product, origin, ['.pi/package.json'], []);
    const result = runCli(product, ['pull']);
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('pnpm install');
  });
});

describe('starter sync apply and failure', () => {
  it('(happy) 入れ子の新しいディレクトリへコピーする → ディレクトリを作ってファイルを置く', () => {
    const { product, origin } = pair();
    writeFile(origin, 'tooling/sub/deep/b.txt', 'B\n');
    writeConfig(product, origin, ['tooling'], []);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('copied (1):');
    expect(readFileSync(join(product, 'tooling/sub/deep/b.txt'), 'utf8')).toBe('B\n');
  });

  it('(happy) 複数の差分のコピーに成功する → 完了件数が予定とは別にcopiedで示される', () => {
    const { product, origin } = pair();
    writeFile(origin, 'tooling/a.ts', 'a\n');
    writeFile(origin, 'tooling/b.ts', 'b\n');
    writeConfig(product, origin, ['tooling'], []);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('copy (2):');
    expect(result.stdout).toContain('copied (2):');
    expect(readFileSync(join(product, 'tooling/a.ts'), 'utf8')).toBe('a\n');
    expect(readFileSync(join(product, 'tooling/b.ts'), 'utf8')).toBe('b\n');
  });

  it('(happy) .pi/package.jsonのコピーを完了する → 同期先ルートでの手動インストールが案内される', () => {
    const { product, origin } = pair();
    writeFile(origin, '.pi/package.json', '{"name":"x"}\n');
    writeConfig(product, origin, ['.pi/package.json'], []);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(installLine('.pi', product));
  });

  it('(error) 複数件のコピー中に書き込みが失敗する → 同期先に反映されるのは失敗前に完了した差分だけである', () => {
    const { product, readonlyDir } = prepareFailurePair();
    try {
      const result = runCli(product, ['pull', '--run']);
      expect(result.status).toBe(1);
      expect(readFileSync(join(product, 'tooling/a.txt'), 'utf8')).toBe('A\n');
      expect(existsSync(join(product, 'tooling/dir/b.txt'))).toBe(false);
    } finally {
      chmodSync(readonlyDir, 0o755);
    }
  });

  it('(error) 複数件のうち一部をコピーしたあと失敗する → 完了件数と失敗パス・理由を示し、プロダクト側での pnpm install を案内する', () => {
    const { product, readonlyDir } = prepareFailurePair();
    try {
      const result = runCli(product, ['pull', '--run']);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('copied (2):');
      expect(result.stdout).toContain('.pi/package.json');
      expect(result.stdout).toContain('tooling/a.txt');
      expect(result.stdout).toContain('failed: tooling/dir/b.txt');
      expect(result.stdout).toMatch(/EACCES|permission denied/u);
      expect(result.stdout).toContain(installLine('.pi', product));
    } finally {
      chmodSync(readonlyDir, 0o755);
    }
  });

  it('(error) packageのコピー後に失敗した後、原因を解消せず再実行する → 再実行の失敗でもプロダクト側での pnpm install を案内する', () => {
    const { product, readonlyDir } = prepareFailurePair();
    try {
      expect(runCli(product, ['pull', '--run']).status).toBe(1);
      const retry = runCli(product, ['pull', '--run']);
      expect(retry.status).toBe(1);
      expect(retry.stdout).toContain('copy (1):');
      expect(retry.stdout).toContain('failed: tooling/dir/b.txt');
      expect(retry.stdout).toContain(installLine('.pi', product));
    } finally {
      chmodSync(readonlyDir, 0o755);
    }
  });

  it('(error) pushで.pi/package.jsonのコピー後に別ファイルが失敗する → 完了分と失敗を示し、スターター側での pnpm install を案内する', () => {
    const { product, origin, readonlyDir } = preparePushFailurePair();
    try {
      const result = runCli(product, ['push', '--run']);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('copied (2):');
      expect(result.stdout).toContain('.pi/package.json');
      expect(result.stdout).toContain('tooling/a.txt');
      expect(result.stdout).toContain('failed: tooling/dir/b.txt');
      expect(result.stdout).toContain(installLine('.pi', origin));
      expect(readFileSync(join(origin, '.pi/package.json'), 'utf8')).toBe('{"name":"x"}\n');
    } finally {
      chmodSync(readonlyDir, 0o755);
    }
  });

  it('(error) pushで.pi/package.json自体のコピーが失敗する → 失敗を示し、同期先への install を案内しない', () => {
    const { product, origin } = pair();
    writeFile(product, '.pi/package.json', '{"name":"x"}\n');
    const readonlyDir = join(origin, '.pi');
    mkdirSync(readonlyDir, { recursive: true });
    chmodSync(readonlyDir, 0o555);
    writeConfig(product, origin, [], ['.pi/package.json']);
    try {
      const result = runCli(product, ['push', '--run']);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('copied (0): none');
      expect(result.stdout).toContain('failed: .pi/package.json');
      expect(result.stdout).not.toContain('pnpm install');
    } finally {
      chmodSync(readonlyDir, 0o755);
    }
  });

  it('(happy) 前回の途中失敗の原因を解消する → 完了分を除く残りの差分だけが再計算される', () => {
    const { product, readonlyDir } = prepareFailurePair();
    try {
      expect(runCli(product, ['pull', '--run']).status).toBe(1);
      chmodSync(readonlyDir, 0o755);
      const result = runCli(product, ['pull', '--run']);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('copy (1):');
      expect(result.stdout).toContain('tooling/dir/b.txt');
      expect(result.stdout).not.toContain('tooling/a.txt');
      expect(readFileSync(join(product, 'tooling/dir/b.txt'), 'utf8')).toBe('B\n');
    } finally {
      chmodSync(readonlyDir, 0o755);
    }
  });
});

describe('starter sync entry', () => {
  it('(happy) モジュールを読み込むだけでは終了コードを変えない → process.exitCodeは未設定のまま', () => {
    expect(process.exitCode).toBeUndefined();
  });

  it('(happy) CLIとして起動する → 方向指定漏れを標準エラーに出して終了コード1になる', () => {
    const { product, origin } = pair();
    writeConfig(product, origin, [], []);
    const result = spawnSync(process.execPath, [CLI], { cwd: product, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('missing direction');
  });
});

describe('starter sync display through CLI', () => {
  it('(happy) pull --runで方向・missing・copy・copiedが同じ計画から示される', () => {
    const { product, origin } = pair();
    writeFile(origin, 'tooling/a.ts', 'a\n');
    writeConfig(product, origin, ['tooling'], []);
    const result = runCli(product, ['pull', '--run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(pullLine(origin, product));
  });

  it('(happy) push --runでプロダクトからスターターへの方向が示される', () => {
    const { product, origin } = pair();
    writeFile(product, 'tooling/a.ts', 'a\n');
    writeConfig(product, origin, [], ['tooling']);
    const result = runCli(product, ['push', '--run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(pushLine(product, origin));
  });
});

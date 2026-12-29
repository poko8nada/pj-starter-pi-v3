import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile, writeJson } from '../../test-support/file-tree.fixture.ts';
import { runCheckCli } from '../test-support/cli.fixture.ts';
import { isCovered } from './index.ts';

const ERROR_WORD = '雛形';
const WARN_WORD = '骨';
const HEADER_1 =
  'ja-check: Report to the owner. warn needs judgement (commit continues); error must be fixed (commit stops).';
const HEADER_2 = 'ja-check: Replacements are ideas; judge by context and content.';

function validConfig(overrides: Record<string, unknown> = {}) {
  return {
    error: { [ERROR_WORD]: 'テンプレート' },
    warn: { [WARN_WORD]: '骨組み' },
    exception: ['骨組み'],
    exclude: ['ROADMAP.md', '**/affected/*.md'],
    ...overrides,
  };
}

function writeConfig(root: string, value: unknown): void {
  writeJson(root, join('tooling', 'config', 'ja-check.json'), value);
}

describe('ja-check CLI', () => {
  it('禁止語・例外語・引用・除外パスが混在 → 対象だけを区分・置換案・件数付きで示し、error を含めば失敗する', () => {
    const root = fakeRoot();
    writeConfig(root, validConfig());
    writeFile(
      root,
      'a.md',
      [
        ERROR_WORD,
        WARN_WORD,
        '骨組み',
        `'${ERROR_WORD}'`,
        `"${ERROR_WORD}"`,
        `\`${ERROR_WORD}\``,
        `骨組みと${WARN_WORD}`,
      ].join('\n') + '\n',
    );
    writeFile(root, 'ROADMAP.md', `${ERROR_WORD}\n`);
    writeFile(root, join('nested', 'ROADMAP.md'), `${ERROR_WORD}\n`);
    writeFile(root, join('issue', '1', 'affected', '01.md'), `${ERROR_WORD}\n`);

    const result = runCheckCli('ja-check', root, [
      'a.md',
      'ROADMAP.md',
      'nested/ROADMAP.md',
      'issue/1/affected/01.md',
      join(root, 'tooling', 'config', 'ja-check.json'),
    ]);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain(HEADER_1);
    expect(result.stdout).toContain(HEADER_2);
    const lines = result.stdout.split('\n');
    expect(lines).toContain(`a.md:1: ${ERROR_WORD} → テンプレート [error] (…[${ERROR_WORD}]…)`);
    expect(lines).toContain(`a.md:2: ${WARN_WORD} → 骨組み [warn] (…[${WARN_WORD}]…)`);
    expect(lines).toContain(`a.md:7: ${WARN_WORD} → 骨組み [warn] (…骨組みと[${WARN_WORD}]…)`);
    expect(lines.some((line) => line.startsWith('nested/ROADMAP.md:1: '))).toBe(true);
    expect(lines.some((line) => line.startsWith('ROADMAP.md:'))).toBe(false);
    expect(lines.some((line) => line.startsWith('issue/'))).toBe(false);
    expect(result.stdout).not.toContain('ja-check.json:1:');
    expect(result.stdout).toContain('ja-check: 5 files, error 2, warn 2.');
  });

  it('warn だけのファイル → 警告を表示して成功する', () => {
    const root = fakeRoot();
    writeConfig(root, validConfig());
    writeFile(root, 'a.md', `${WARN_WORD}\n`);

    const result = runCheckCli('ja-check', root, ['a.md']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`a.md:1: ${WARN_WORD} → 骨組み [warn]`);
    expect(result.stdout).toContain('ja-check: 1 files, error 0, warn 1.');
    expect(result.stdout).not.toContain('No findings.');
  });

  it('絶対パスとシンボリックリンク経由の除外パス → 除外し、同名の除外外ファイルは報告する', () => {
    const root = fakeRoot();
    const parent = fakeRoot();
    const alias = join(parent, 'alias');
    symlinkSync(root, alias, 'dir');
    writeConfig(root, validConfig({ exclude: ['ROADMAP.md'] }));
    writeFile(root, 'ROADMAP.md', `${ERROR_WORD}\n`);
    writeFile(root, 'src/ROADMAP.md', `${ERROR_WORD}\n`);

    const result = runCheckCli('ja-check', root, [
      join(root, 'ROADMAP.md'),
      join(alias, 'ROADMAP.md'),
      'src/ROADMAP.md',
    ]);

    expect(result.status).toBe(1);
    const hits = result.stdout.split('\n').filter((line) => line.includes('ROADMAP.md:1:'));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatch(/^src\/ROADMAP\.md:1:/);
    expect(result.stdout).toContain('ja-check: 3 files, error 1, warn 0.');
  });

  it('設定ファイルがない → 未設定の案内を出して成功する', () => {
    const root = fakeRoot();
    writeFile(root, 'a.md', `${ERROR_WORD}\n`);

    const result = runCheckCli('ja-check', root, ['a.md']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(HEADER_1);
    expect(result.stdout).toContain('ja-check: No config.');
    expect(result.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
    expect(result.stdout).not.toContain('ja-check: No findings.');
  });

  it.each([
    { name: '不正な JSON の設定', body: '{not json' },
    {
      name: '必須キーが欠ける設定',
      body: JSON.stringify({ error: {}, warn: {}, exception: [] }),
    },
    { name: 'exclude が配列でない設定', body: JSON.stringify(validConfig({ exclude: 'x' })) },
  ])('$name → 設定エラーを理由付きで示して失敗する', ({ body }) => {
    const root = fakeRoot();
    writeFile(root, join('tooling', 'config', 'ja-check.json'), body);
    writeFile(root, 'a.md', 'ok\n');

    const result = runCheckCli('ja-check', root, ['a.md']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain(HEADER_1);
    expect(result.stdout).toContain(HEADER_2);
    expect(result.stderr).toContain('ja-check.json is not valid JSON');
    expect(result.stdout).not.toContain('files, error');
    expect(result.stdout).not.toContain('No findings.');
  });

  it('対象が空 → 設定を読まずに成功する', () => {
    const root = fakeRoot();
    writeFile(root, join('tooling', 'config', 'ja-check.json'), '{not json');

    const result = runCheckCli('ja-check', root, []);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ja-check: No findings.');
    expect(result.stdout).toContain('ja-check: 0 files, error 0, warn 0.');
    expect(result.stdout).not.toContain('ja-check: No config.');
    expect(result.stderr).toBe('');
  });

  it('読めない対象だけ → 飛ばして成功する', () => {
    const root = fakeRoot();
    writeConfig(root, validConfig());

    const result = runCheckCli('ja-check', root, ['missing.md', 'missing.ts']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ja-check: No findings.');
    expect(result.stdout).toContain('ja-check: 2 files, error 0, warn 0.');
  });
});

describe('isCovered', () => {
  it.each([
    { name: '例外語の内側の一致', line: '窓口', at: 1, expected: true },
    { name: '例外語より前の一致', line: '口窓口', at: 0, expected: false },
    { name: '例外語より後の一致', line: '窓口口', at: 2, expected: false },
    { name: '例外語と 1 字違う語', line: '入り口', at: 2, expected: false },
  ])('$name → $expected', ({ line, at, expected }) => {
    expect(isCovered(line, at, '口', ['窓口', '入口'])).toBe(expected);
  });
});

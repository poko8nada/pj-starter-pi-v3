/**
 * `tooling/checks/` の統合テストを、子プロセスとして実行して試す。
 *
 * fake root は共有の `fakeRoot()`、ファイルと設定は共有の `writeFile` と `writeJson` で作る。
 * Unit のケースは実装の隣（`tooling/checks/suppression-check/index.test.ts`）に置く。
 */

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gitRepo } from '../test-support/git-repo.fixture.ts';
import {
  FAILED,
  OK,
  fakeRoot,
  linkNodeBin,
  linkNodeModule,
  statusLine,
  writeFile,
  writeJson,
} from '../../test/scripts.fixture.ts';
import { stubTsc } from '../../test/tsc.fixture.ts';
import { aDirective, anAllow } from '../../test/checks.fixture.ts';
import {
  ERROR_WORD,
  FORMAT_CONFIG,
  JA_HEADER_1,
  JA_HEADER_2,
  SUPPRESSION_HEADER_1,
  SUPPRESSION_HEADER_2,
  WARN_WORD,
  writeAllow,
  writeAllowedTree,
  writeTwoViolations,
  writeViolationTree,
} from './checks.integration.fixture.ts';

const JA_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'ja-check', 'index.ts');

interface JaCheckConfig {
  readonly error: Readonly<Record<string, string>>;
  readonly warn: Readonly<Record<string, string>>;
  readonly exception: readonly string[];
  readonly exclude: readonly string[];
}

type JaTestConfig = JaCheckConfig;

interface JaRunOut {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runJa(root: string, args: readonly string[]): JaRunOut {
  const result = spawnSync('node', [JA_SCRIPT, ...args], { encoding: 'utf8', cwd: root });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function writeJaConfig(root: string, value: unknown): void {
  writeJson(root, join('tooling', 'config', 'ja-check.json'), value);
}

function validJaConfig(): JaTestConfig {
  return {
    error: { [ERROR_WORD]: 'replacement-error' },
    warn: { [WARN_WORD]: 'replacement-warn' },
    exception: [],
    exclude: [],
  };
}

describe('ja-check', () => {
  it('(happy) md内のwarn語（2文字目） → warn行を出してexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const file = writeFile(root, 'a.md', `x${WARN_WORD}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain(`${file}:1: ${WARN_WORD}`);
    expect(out.stdout).toContain('[warn]');
    expect(out.stdout).toContain(`${WARN_WORD} → replacement-warn`);
    expect(out.stdout).toContain(`(…x[${WARN_WORD}]…)`);
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 1.');
    expect(out.stdout).not.toContain('ja-check: No findings.');
    expect(out.stdout).not.toContain('ja-check: No config.');
    const h1At = out.stdout.indexOf(JA_HEADER_1);
    expect(h1At).toBe(0);
  });

  it('(error) md内のerror語（2文字目） → error行を出してexit 1', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const file = writeFile(root, 'a.md', `x${ERROR_WORD}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain(`${file}:1: ${ERROR_WORD}`);
    expect(out.stdout).toContain('[error]');
    expect(out.stdout).toContain(`${ERROR_WORD} → replacement-error`);
    expect(out.stdout).toContain(`(…x[${ERROR_WORD}]…)`);
    expect(out.stdout).toContain('ja-check: 1 files, error 1, warn 0.');
  });

  it('(empty) 引数なし → サマリー行を出してexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const out = runJa(root, []);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 0 files, error 0, warn 0.');
  });

  it('(empty) 引数なしで設定が欠落または破損している → 設定を読まずに対象0件としてexit 0', () => {
    const missingRoot = fakeRoot();
    const missing = runJa(missingRoot, []);
    expect(missing.status).toBe(0);
    expect(missing.stdout).toContain('ja-check: No findings.');
    expect(missing.stdout).toContain('ja-check: 0 files, error 0, warn 0.');
    expect(missing.stdout).not.toContain('No config.');
    expect(missing.stderr).toBe('');

    const brokenRoot = fakeRoot();
    writeFile(brokenRoot, join('tooling', 'config', 'ja-check.json'), '{not json');
    const broken = runJa(brokenRoot, []);
    expect(broken.status).toBe(0);
    expect(broken.stdout).toContain('ja-check: No findings.');
    expect(broken.stdout).toContain('ja-check: 0 files, error 0, warn 0.');
    expect(broken.stderr).toBe('');
  });

  it('(boundary) 読めないファイルを渡す → スキップしてサマリー行を出してexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const missing = join(root, 'missing.md');
    const out = runJa(root, [missing]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(happy) ja-check.json自体のerror語 → 報告せずにexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, {
      ...validJaConfig(),
      error: { [ERROR_WORD]: `x${ERROR_WORD}y` },
    });
    const self = join(root, 'tooling', 'config', 'ja-check.json');
    const out = runJa(root, [self]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
  });

  it.each(["'", '"', '`'])('(happy) error語を%sで囲んだ行 → 報告せずにexit 0', (quote) => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const file = writeFile(root, 'a.md', `${quote}${ERROR_WORD}${quote}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it("(happy) it('骨extra')の行 → warn行を出してexit 0", () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const content = `it('${WARN_WORD}extra')\n`;
    const file = writeFile(root, 'a.md', content);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('[warn]');
    expect(out.stdout).toContain(`(…it('[${WARN_WORD}]extra')…)`);
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 1.');
  });

  it('(happy) 前後が同じ文字で15文字の行 → 前後10文字に切り詰めたwarn行を出してexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const side = 'x'.repeat(15);
    const file = writeFile(root, 'a.md', `${side}${WARN_WORD}${side}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('[warn]');
    expect(out.stdout).toContain(`(…${'x'.repeat(10)}[${WARN_WORD}]${'x'.repeat(10)}…)`);
    expect(out.stdout).not.toContain(side);
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 1.');
  });

  it('(empty) 該当なしのmd → No findings行を出してexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
    expect(out.stdout).not.toContain('[warn]');
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).not.toContain('ja-check: No config.');
  });

  it('(empty) 設定なし → No config行をサマリーより前に出してexit 0', () => {
    const root = fakeRoot();
    const file = writeFile(root, 'a.md', `${ERROR_WORD}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('ja-check: No config.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
    expect(out.stdout).not.toContain('ja-check: No findings.');
    expect(out.stdout).not.toContain('設定なし');
    const noConfigAt = out.stdout.indexOf('ja-check: No config.');
    const summaryAt = out.stdout.indexOf('ja-check: 1 files, error 0, warn 0.');
    expect(noConfigAt).toBeGreaterThanOrEqual(0);
    expect(summaryAt).toBeGreaterThan(noConfigAt);
  });

  it('(error) 壊れた設定 → exit 1', () => {
    const root = fakeRoot();
    writeFile(root, join('tooling', 'config', 'ja-check.json'), '{not json');
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stderr).toContain('is not valid JSON');
    expect(out.stdout).not.toContain('files, error');
    expect(out.stdout).not.toContain('ja-check: No findings.');
  });

  it('(error) 頂点がnullの設定 → 冒頭2行を出してexit 1', () => {
    const root = fakeRoot();
    writeFile(root, join('tooling', 'config', 'ja-check.json'), JSON.stringify(null));
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
  });

  it('(error) 余分なキーがある設定 → 冒頭2行を出してexit 1', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), extra: 1 });
    const file = writeFile(root, 'a.md', `${WARN_WORD}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stderr).toContain('is not valid JSON');
    expect(out.stdout).not.toContain('files, error');
  });

  it('(error) errorまたはwarnがオブジェクトでない設定 → 冒頭2行を出してexit 1', () => {
    for (const key of ['error', 'warn'] as const) {
      const root = fakeRoot();
      writeJaConfig(root, { ...validJaConfig(), [key]: 'x' });
      const file = writeFile(root, 'a.md', 'ok\n');
      const out = runJa(root, [file]);
      expect(out.status).toBe(1);
      expect(out.stdout).toContain(JA_HEADER_1);
      expect(out.stdout).toContain(JA_HEADER_2);
      expect(out.stderr).toContain('is not valid JSON');
      expect(out.stdout).not.toContain('files, error');
    }
  });

  it('(happy) exceptionに含まれる語 → No findingsでexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exception: ['骨組み'] });
    const file = writeFile(root, 'a.md', '骨組み\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(error) exceptionの要素が文字列でない設定 → 冒頭2行を出してexit 1', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exception: [1] });
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stderr).toContain('is not valid JSON');
    expect(out.stdout).not.toContain('files, error');
  });

  it('(error) errorまたはwarnの置換値が文字列でない設定 → 冒頭2行を出してexit 1', () => {
    for (const key of ['error', 'warn'] as const) {
      const root = fakeRoot();
      writeJaConfig(root, { ...validJaConfig(), [key]: { [ERROR_WORD]: 1 } });
      const file = writeFile(root, 'a.md', 'ok\n');
      const out = runJa(root, [file]);
      expect(out.status).toBe(1);
      expect(out.stdout).toContain(JA_HEADER_1);
      expect(out.stdout).toContain(JA_HEADER_2);
      expect(out.stderr).toContain('is not valid JSON');
      expect(out.stdout).not.toContain('files, error');
    }
  });
});

describe('ja-check exclude', () => {
  it('(happy) excludeがROADMAP.mdで引数が相対パス → 報告せずにexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exclude: ['ROADMAP.md'] });
    writeFile(root, 'ROADMAP.md', `${ERROR_WORD}\n`);
    const out = runJa(root, ['ROADMAP.md']);
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(happy) excludeが**/affected/*.mdで行がissue配下のaffected/01.mdのerror語 → 報告せずにexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exclude: ['**/affected/*.md'] });
    const file = writeFile(root, join('issue', '999-test', 'affected', '01.md'), `${ERROR_WORD}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(happy) excludeがROADMAP.mdで行がsrc配下のROADMAP.mdのerror語 → 報告してexit 1', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exclude: ['ROADMAP.md'] });
    const file = writeFile(root, join('src', 'ROADMAP.md'), `${ERROR_WORD}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('[error]');
    expect(out.stdout).toContain(`(…[${ERROR_WORD}]…)`);
    expect(out.stdout).toContain('ja-check: 1 files, error 1, warn 0.');
  });

  it('(error) excludeがない設定 → headerの2行を出してexit 1', () => {
    const root = fakeRoot();
    const config = Object.fromEntries(
      Object.entries(validJaConfig()).filter(([key]) => key !== 'exclude'),
    );
    writeJaConfig(root, config);
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
  });

  it('(error) excludeが配列でない設定 → headerの2行を出してexit 1', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exclude: 'x' });
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
  });

  it('(error) excludeの要素が文字列でない設定 → headerの2行を出してexit 1', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exclude: [1] });
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
  });
});

const SUPPRESSION_SCRIPT = join(
  process.cwd(),
  'tooling',
  'checks',
  'suppression-check',
  'index.ts',
);

function runCli(
  root: string,
  args: readonly string[],
): { status: number; stdout: string; stderr: string } {
  const result = spawnSync('node', [SUPPRESSION_SCRIPT, ...args], { encoding: 'utf8', cwd: root });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

describe('suppression-check cli', () => {
  it('(error) --unknownを渡す → exit 1とstderr', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    const out = runCli(root, ['--unknown']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('suppression-check: unknown argument');
  });

  it('(boundary) missing.tsを渡す → 飛ばしてexit 0', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    const out = runCli(root, ['missing.ts']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('0 files');
  });

  it('(error) subディレクトリを渡す → exit 1とstderr', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    writeFile(root, 'sub/a.ts', 'ok\n');
    const out = runCli(root, ['sub']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('not a file');
  });

  it('(happy) パスなし → 全体を集めてa.tsの行を出してexit 1', () => {
    const root = fakeRoot();
    writeViolationTree(root);
    const out = runCli(root, []);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('a.ts:1:');
  });

  it('(error) 対象内外のパスが混在 → 対象の 2 件だけを違反として報告する', () => {
    const root = fakeRoot();
    writeTwoViolations(root);
    writeFile(root, 'c.md', `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`);
    const out = runCli(root, ['a.ts', join(root, 'b.ts'), 'c.md', 'missing.ts']);
    expect(out.status).toBe(1);
    expect(out.stdout.indexOf(SUPPRESSION_HEADER_1)).toBe(0);
    expect(out.stdout).toContain(SUPPRESSION_HEADER_2);
    expect(out.stdout).toContain(
      'a.ts:1: eslint-disable-next-line [eslint] max-params not allowed',
    );
    expect(out.stdout).toContain('b.ts:1: @ts-expect-error [tsc] all not allowed');
    expect(out.stdout).toContain('suppression-check: 2 files, 2 violations, 0 allowed.');
    expect(out.stdout.indexOf('a.ts:1:')).toBeLessThan(out.stdout.indexOf('b.ts:1:'));
  });

  it('(happy) --files付きでパスを渡す → 指定ファイルだけを検査する', () => {
    const root = fakeRoot();
    writeTwoViolations(root);
    const out = runCli(root, ['--files', 'a.ts']);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('a.ts:1:');
    expect(out.stdout).toContain('suppression-check: 1 files, 1 violations, 0 allowed.');
    expect(out.stdout).not.toContain('b.ts');
  });

  it('(boundary) --filesのみ → 対象0ファイルでexit 0', () => {
    const root = fakeRoot();
    writeViolationTree(root);
    const out = runCli(root, ['--files']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('suppression-check: 0 files, 0 violations, 0 allowed.');
  });
});

describe('suppression-check display', () => {
  it('(happy) 項目は当たるがReasonがない抑制 → no Reason lineの行と件数を出してexit 1', () => {
    const root = fakeRoot();
    writeAllow(root, [anAllow('a.ts')]);
    writeFile(
      root,
      'a.ts',
      `const x = 1;\n// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('no Reason line: add // Reason: above');
    expect(out.stdout).toContain('suppression-check: 1 files, 1 violations, 0 allowed.');
  });

  it('(happy) すべて許可 → No findings.と件数を出してexit 0', () => {
    const root = fakeRoot();
    writeAllowedTree(root);
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('No findings.');
    expect(out.stdout).toContain('suppression-check: 1 files, 0 violations, 1 allowed.');
  });

  it('(empty) 抑制なし → No findings.と件数を出してexit 0', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    writeFile(root, 'a.ts', 'const x = 1;\n');
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('No findings.');
    expect(out.stdout).toContain('suppression-check: 1 files, 0 violations, 0 allowed.');
  });

  it('(happy) ルールなしの抑制 → allと書いてexit 1', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    writeFile(root, 'a.ts', `// ${aDirective({ tool: 'tsc', scope: 'next-line' })}\n`);
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('a.ts:1: @ts-expect-error [tsc] all not allowed');
  });

  it('(happy) --reportで許可済みを渡す → allowedの行を出してexit 0', () => {
    const root = fakeRoot();
    writeAllowedTree(root);
    const out = runCli(root, ['--report', 'a.ts']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('a.ts:2: eslint-disable-next-line [eslint] max-params allowed');
  });

  it('(error) 抑制指令の設定が不正な JSON → 設定を読めない理由を報告する', () => {
    const root = fakeRoot();
    writeFile(root, join('tooling', 'config', 'suppression-check.json'), '{not json');
    writeFile(root, 'a.ts', 'const x = 1;\n');
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('suppression-check:');
    expect(out.stderr).toContain('is not valid JSON');
  });
});

describe('suppression-check files', () => {
  it('(happy) .piと生成物に同じ違反がある → 生成物を除いた.piの違反だけが報告される', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    const violation = `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`;
    writeFile(root, '.pi/x.ts', violation);
    writeFile(root, 'dist/a.ts', violation);
    writeFile(root, 'node_modules/a.ts', violation);
    writeFile(root, '.next/a.ts', violation);
    writeFile(root, '.git/a.ts', violation);
    writeFile(root, 'keep.ts', 'ok\n');
    const out = runCli(root, []);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('.pi/x.ts:1:');
    expect(out.stdout).not.toContain('dist/a.ts');
    expect(out.stdout).not.toContain('node_modules/a.ts');
    expect(out.stdout).not.toContain('.next/a.ts');
    expect(out.stdout).not.toContain('.git/a.ts');
    expect(out.stdout).toContain('suppression-check: 2 files, 1 violations, 0 allowed.');
  });

  it('(empty) mdとjson → 0ファイル', () => {
    const root = fakeRoot();
    writeFile(root, 'a.md', '# hi\n');
    writeFile(root, 'a.json', '{}\n');
    const out = runCli(root, []);
    expect(out.stdout).toContain('suppression-check: 0 files, 0 violations, 0 allowed.');
  });

  it('(empty) 設定がない → 0 allowed', () => {
    const root = fakeRoot();
    writeFile(root, 'a.ts', 'ok\n');
    const out = runCli(root, ['a.ts']);
    expect(out.stdout).toContain('suppression-check: 1 files, 0 violations, 0 allowed.');
  });

  it('(error) allow以外の鍵 → 理由を出してexit 1', () => {
    const root = fakeRoot();
    writeJson(root, join('tooling', 'config', 'suppression-check.json'), {
      allow: [],
      extra: 1,
    });
    writeFile(root, 'a.ts', 'ok\n');
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('must have only allow');
  });

  it('(error) rulesが空または文字列以外を含む → 理由を出してexit 1', () => {
    for (const rules of [[], [1]]) {
      const root = fakeRoot();
      writeJson(root, join('tooling', 'config', 'suppression-check.json'), {
        allow: [{ path: 'src/*.ts', rules }],
      });
      const out = runCli(root, ['a.ts']);
      expect(out.status).toBe(1);
      expect(out.stderr).toContain('rules must be a non-empty array of strings');
    }
  });
});

const TYPECHECK_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'typecheck', 'index.ts');

interface TypecheckRunOut {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runTypecheck(root: string, env: Record<string, string> = {}): TypecheckRunOut {
  const result = spawnSync('node', [TYPECHECK_SCRIPT], {
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, ...env },
  });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function runTypecheckArgs(root: string, args: readonly string[]): TypecheckRunOut {
  const result = spawnSync('node', [TYPECHECK_SCRIPT, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, STUB_FAIL: '' },
  });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

describe('typecheck', () => {
  it('(error) 参照されない .pi の実装に型エラーがある → 全体の型チェックで検出する', () => {
    const root = fakeRoot();
    copyFileSync('tsconfig.json', join(root, 'tsconfig.json'));
    linkNodeBin(root, 'tsc');
    linkNodeModule(root, '@types');
    writeFile(root, 'main.ts', 'export const value = 1;\n');
    writeFile(root, '.pi/extensions/a.ts', 'export const value: number = "invalid";\n');

    const result = runTypecheck(root);
    expect(result.stdout).toMatch(/\.pi\/extensions\/a\.ts\(1,\d+\): error TS2322/);
  });

  it('(happy) rootと.piにtsconfigがある → 2つの範囲をokで出してexit 0', () => {
    const scope = '.pi';
    const rootName = 'root';
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    const out = runTypecheck(root);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(statusLine(rootName, OK));
    expect(out.stdout).toContain(statusLine(scope, OK));
    expect(out.stdout).toContain(join(root, 'tsconfig.json'));
    expect(out.stdout).toContain(join(root, scope, 'tsconfig.json'));
    expect(out.stdout.indexOf(join(root, 'tsconfig.json'))).toBeLessThan(
      out.stdout.indexOf(join(root, scope, 'tsconfig.json')),
    );
  });

  it('(error) 1つの範囲が失敗する → その範囲だけfailedの行を出してexit 1', () => {
    const scope = '.pi';
    const rootName = 'root';
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    const out = runTypecheck(root, { STUB_FAIL: scope });
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(statusLine(rootName, OK));
    expect(out.stdout).toContain(statusLine(scope, FAILED));
  });

  it('(boundary) tsconfigを持たない.opencodeがある → その行を出さずにexit 0', () => {
    const scope = '.pi';
    const missing = '.opencode';
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    writeFile(root, join(missing, 'a.ts'), 'ok\n');
    const out = runTypecheck(root);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(statusLine(scope, OK));
    expect(out.stdout).not.toContain(missing);
  });

  it('(empty) tsconfig.jsonが1つも無い → 1行のエラーでexit 1', () => {
    const root = fakeRoot();
    stubTsc(root);
    const out = runTypecheck(root);
    expect(out.status).toBe(1);
    expect(out.stderr.trim().split('\n')).toHaveLength(1);
    expect(out.stderr).toContain('no tsconfig.json');
  });

  it('(boundary) node_modules・.git・入れ子の設定がある → 除外して入れ子の相対パスで検査する', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, 'node_modules/pkg/tsconfig.json', '{}');
    writeFile(root, '.git/tsconfig.json', '{}');
    writeFile(root, '.pi/sub/tsconfig.json', '{}');

    const out = runTypecheck(root);

    expect(out.status).toBe(0);
    expect(out.stdout).toContain(join(root, '.pi/sub/tsconfig.json'));
    expect(out.stdout).not.toContain(join(root, 'node_modules'));
    expect(out.stdout).not.toContain(join(root, '.git'));
    expect(out.stdout).not.toContain('Stryker');
  });

  it('(happy) 互換オプションと--filesで検査する → 一時設定でexit 0', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    const file = writeFile(root, 'a.ts');

    const out = runTypecheckArgs(root, ['--no-error-on-unmatched-pattern', '--files', file]);

    expect(out.status).toBe(0);
    expect(out.stdout).toContain('.typecheck-staged');
  });

  it('(error) 未知の引数 → exit 1とstderr', () => {
    const root = fakeRoot();

    const out = runTypecheckArgs(root, ['--bogus']);

    expect(out.status).toBe(1);
    expect(out.stderr).toContain('unknown argument: --bogus');
  });
});

const STAGED_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'typecheck', 'index.ts');
const STUB_MARK = 'stub -p';

interface StagedRunOut {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runStaged(root: string, args: readonly string[]): StagedRunOut {
  const result = spawnSync('node', [STAGED_SCRIPT, '--files', ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, STUB_FAIL: '' },
  });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

describe('typecheck-staged', () => {
  it('(empty) 対象が無い → exit 0', () => {
    const root = fakeRoot();
    stubTsc(root);
    expect(runStaged(root, []).status).toBe(0);
  });

  it.each(['.js', '.jsx', '.ts', '.tsx', '.mts', '.cts', '.mjs', '.cjs'])(
    '(happy) %sを渡す → stubを回してexit 0',
    (ext) => {
      const root = fakeRoot();
      stubTsc(root);
      writeFile(root, 'tsconfig.json', '{}');
      const file = writeFile(root, `a${ext}`);
      const out = runStaged(root, [file]);
      expect(out.status).toBe(0);
      expect(out.stdout).toContain(STUB_MARK);
    },
  );

  it('(happy) a.mdを渡す → stubを回さずにexit 0', () => {
    const root = fakeRoot();
    stubTsc(root);
    // tsconfig が無いと .md の除外と tsconfig の欠落を区別できないため置く
    writeFile(root, 'tsconfig.json', '{}');
    const md = writeFile(root, 'a.md', '# hi\n');
    const out = runStaged(root, [md]);
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain(STUB_MARK);
  });

  it('(happy) .piにtsconfigがある → 最寄りの.piの範囲で回してexit 0', () => {
    const scope = '.pi';
    const root = fakeRoot();
    stubTsc(root);
    // ルートの tsconfig は置かない。.pi の tsconfig だけがある
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    const target = writeFile(root, join(scope, 'extensions', 'a.ts'));
    const out = runStaged(root, [target]);
    expect(out.status).toBe(0);
    // 一時 tsconfig は .pi の下に置かれる（`-p` のパスに .pi が入る）
    expect(out.stdout).toContain(join(root, scope));
  });

  it('(boundary) .piにtsconfigがない → 最寄りのrootの範囲で回してexit 0', () => {
    const scope = '.pi';
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    const target = writeFile(root, join(scope, 'extensions', 'a.ts'));
    const out = runStaged(root, [target]);
    expect(out.status).toBe(0);
    // 一時 tsconfig は root の下に置かれる（`-p` のパスに .pi が入らない）
    expect(out.stdout).toContain(STUB_MARK);
    expect(out.stdout).not.toContain(join(root, scope));
  });

  it('(boundary) ルートの外にだけtsconfigがある → その設定を拾わずexit 0', () => {
    const parent = fakeRoot();
    const root = join(parent, 'inner');
    stubTsc(root);
    writeFile(parent, 'tsconfig.json', '{}');
    const target = writeFile(root, 'a.ts');

    const out = runStaged(root, [target]);

    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain(STUB_MARK);
  });

  it('(happy) 実tscで指定ファイルだけを検査する → 型エラーを検出してexit 1', () => {
    const root = fakeRoot();
    linkNodeBin(root, 'tsc');
    linkNodeModule(root, '@types');
    writeFile(
      root,
      'tsconfig.json',
      JSON.stringify({
        compilerOptions: {
          target: 'ESNext',
          module: 'ESNext',
          moduleResolution: 'Bundler',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          types: ['node'],
        },
      }),
    );
    const a = writeFile(root, 'a.ts', 'export const value: number = "invalid";\n');
    writeFile(root, 'b.ts', 'export const other: number = "invalid";\n');

    const out = runStaged(root, [a]);

    expect(out.status).toBe(1);
    expect(out.stdout).toMatch(/a\.ts\(1,\d+\): error TS2322/);
    expect(out.stdout).not.toContain('b.ts');
    expect(existsSync(join(root, 'a.js'))).toBe(false);
  });

  it('(happy) noEmitのないtsconfigで全体検査 → .jsを生成せずexit 0', () => {
    const root = fakeRoot();
    linkNodeBin(root, 'tsc');
    linkNodeModule(root, '@types');
    writeFile(
      root,
      'tsconfig.json',
      JSON.stringify({
        compilerOptions: {
          target: 'ESNext',
          module: 'ESNext',
          moduleResolution: 'Bundler',
          strict: true,
          skipLibCheck: true,
          types: ['node'],
        },
      }),
    );
    writeFile(root, 'a.ts', 'export const value = 1;\n');

    const out = runTypecheck(root);

    expect(out.status).toBe(0);
    expect(existsSync(join(root, 'a.js'))).toBe(false);
  });

  it('(happy) --filesを付けずにファイルを渡す → 一時設定でexit 0', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    const file = writeFile(root, 'a.ts');

    const out = runTypecheckArgs(root, [file]);

    expect(out.status).toBe(0);
    expect(out.stdout).toContain('.typecheck-staged');
  });
});

const GIT_CHECK_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'git-check', 'index.ts');
const FORMAT_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'format', 'index.ts');
const LEFTHOOK_BIN = join(process.cwd(), 'node_modules', '.bin', 'lefthook');

/** 整形を実行できる一時 Git リポジトリを作る。 */
function formatRepo(files: Readonly<Record<string, string>> = {}) {
  const repo = gitRepo({
    files: {
      '.gitignore': 'node_modules\n',
      '.npmrc': 'verify-deps-before-run=false\n',
      '.oxfmtrc.json': FORMAT_CONFIG,
      'lefthook.yaml': readFileSync(join(process.cwd(), 'lefthook.yaml'), 'utf8'),
      'package.json': `${JSON.stringify(
        { private: true, scripts: { format: `node ${FORMAT_SCRIPT}` } },
        null,
        2,
      )}\n`,
      ...files,
    },
    commit: 'base',
  });
  linkNodeBin(repo.dir, 'oxfmt');
  return repo;
}

/** 一時リポジトリで pre-commit の format ジョブを実行する。 */
function runPreCommitFormat(root: string) {
  return spawnSync(
    LEFTHOOK_BIN,
    [
      'run',
      'pre-commit',
      '--job',
      'format',
      '--force',
      '--no-tty',
      '--no-auto-install',
      '--no-stage-fixed',
    ],
    { encoding: 'utf8', cwd: root },
  );
}

describe('pre-commit format', () => {
  it('(happy) 整形対象と設定で除外したファイルが混在する → pre-commitと手動整形が除外を除く同じ集合を整形する', () => {
    const repo = formatRepo();
    const original: Readonly<Record<string, string>> = {
      'a.yaml': 'a:   1\n',
      'b.yml': 'b:   2\n',
      'c.css': 'a{color:red}\n',
      'd.html': '<div>   <p>x</p>   </div>\n',
      'ignored.yaml': 'ignored:   3\n',
    };
    for (const [rel, content] of Object.entries(original)) {
      writeFile(repo.dir, rel, content);
    }
    repo.git.stagePaths(repo.dir, Object.keys(original));

    const pre = runPreCommitFormat(repo.dir);
    expect(pre.status).toBe(0);

    const manual = fakeRoot();
    linkNodeBin(manual, 'oxfmt');
    writeFile(manual, '.oxfmtrc.json', FORMAT_CONFIG);
    for (const [rel, content] of Object.entries(original)) {
      writeFile(manual, rel, content);
    }
    const manualResult = spawnSync('node', [FORMAT_SCRIPT, '--files', ...Object.keys(original)], {
      encoding: 'utf8',
      cwd: manual,
    });
    expect(manualResult.status).toBe(0);

    for (const [rel, content] of Object.entries(original)) {
      const preContent = readFileSync(join(repo.dir, rel), 'utf8');
      expect(preContent).toBe(readFileSync(join(manual, rel), 'utf8'));
      if (rel === 'ignored.yaml') {
        expect(preContent).toBe(content);
      } else {
        expect(preContent).not.toBe(content);
      }
    }
  });

  it('(happy) 未整形のステージ済みファイルと未ステージのファイルがある → ステージ済みだけを整形する', () => {
    const repo = formatRepo({ 'staged.ts': 'const a = 1;\n', 'unstaged.ts': 'const b = 2;\n' });
    writeFile(repo.dir, 'staged.ts', 'const a=1\n');
    writeFile(repo.dir, 'unstaged.ts', 'const b=2\n');
    repo.git.stagePaths(repo.dir, ['staged.ts']);

    const result = runPreCommitFormat(repo.dir);

    expect(result.status).toBe(0);
    expect(readFileSync(join(repo.dir, 'staged.ts'), 'utf8')).toBe('const a = 1;\n');
    expect(readFileSync(join(repo.dir, 'unstaged.ts'), 'utf8')).toBe('const b=2\n');
  });

  it('(empty) 削除のみをステージし未ステージのファイルに整形差分がある → 未ステージのファイルを書き換えない', () => {
    const repo = formatRepo({
      'deleted.css': 'a {\n  color: red;\n}\n',
      'unstaged.ts': 'const b = 2;\n',
    });
    rmSync(join(repo.dir, 'deleted.css'));
    writeFile(repo.dir, 'unstaged.ts', 'const b=2\n');
    repo.git.stagePaths(repo.dir, ['deleted.css']);

    const result = runPreCommitFormat(repo.dir);

    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(readFileSync(join(repo.dir, 'unstaged.ts'), 'utf8')).toBe('const b=2\n');
  });
});

function runGitCheck(
  root: string,
  args: readonly string[],
): { status: number; stdout: string; stderr: string } {
  const result = spawnSync('node', [GIT_CHECK_SCRIPT, ...args], { encoding: 'utf8', cwd: root });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

describe('git-check', () => {
  it('(error) 正常なファイルと Git を直接起動するテストファイルを指定する → 失敗の終了コードを返す', () => {
    const root = fakeRoot();
    writeFile(root, 'ok.ts', 'export const value = 1;\n');
    writeFile(
      root,
      'bad.test.ts',
      ["import { spawnSync } from 'node:child_process';", "spawnSync('git', ['status']);"].join(
        '\n',
      ),
    );

    const result = runGitCheck(root, ['ok.ts', 'bad.test.ts']);

    expect(result.status).toBe(1);
    expect(result.stdout.split('\n')).toContain(
      'bad.test.ts:2:1: spawnSync uses git directly; use tooling/git/index.ts instead',
    );
    expect(result.stdout).toContain('tooling/git/index.ts');
    expect(result.stdout).not.toContain('lib/git-env.mjs');
    expect(result.stdout).not.toContain('No findings.');
  });

  it('(happy) 違反の無いルートで引数なし → No findings.を出してexit 0', () => {
    const root = fakeRoot();
    writeFile(root, 'ok.ts', 'export const value = 1;\n');

    const result = runGitCheck(root, []);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('No findings.');
    expect(result.stdout).toContain('git-check: 1 files, 0 violations.');
  });

  it('(happy) --filesで指定したファイルだけを検査する → 別ファイルの違反を無視してexit 0', () => {
    const root = fakeRoot();
    writeFile(root, 'ok.ts', 'export const value = 1;\n');
    writeFile(
      root,
      'other/bad.ts',
      ["import { spawnSync } from 'node:child_process';", "spawnSync('git', ['status']);"].join(
        '\n',
      ),
    );

    const result = runGitCheck(root, ['--files', 'ok.ts']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('No findings.');
    expect(result.stdout).not.toContain('other/bad.ts');
  });

  it('(boundary) --filesのみ → 対象0ファイルでexit 0', () => {
    const root = fakeRoot();
    writeFile(root, 'bad.test.ts', "spawnSync('git', ['status']);\n");

    const result = runGitCheck(root, ['--files']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('git-check: 0 files, 0 violations.');
  });

  it('(error) --unknownを渡す → exit 1とstderr', () => {
    const root = fakeRoot();

    const result = runGitCheck(root, ['--bogus']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown argument: --bogus');
  });
});

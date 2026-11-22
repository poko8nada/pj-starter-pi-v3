/**
 * `scripts/checks/` の Integration テストを、子プロセスとして実行して試す。
 *
 * fake root は共有の `fakeRoot()`、ファイルと設定は共有の `writeFile` と `writeJson` で作る。
 * Unit のケースは実装の隣（`scripts/checks/suppression-check.test.ts`）に置く。
 */

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FAILED,
  INVALID_LIST_LINE,
  OK,
  fakeRoot,
  statusLine,
  writeFile,
  writeJson,
} from '../test/scripts.fixture.ts';
import { stubTsc } from '../test/tsc.fixture.ts';
import { writeScopes } from './checks/checks.fixture.ts';

const JA_SCRIPT = join(process.cwd(), 'scripts', 'checks', 'ja-check.mjs');

const WARN_WORD = '骨';
const ERROR_WORD = '雛形';

const JA_HEADER_1 =
  'ja-check: Report to the owner. warn needs judgement (commit continues); error must be fixed (commit stops).';
const JA_HEADER_2 = 'ja-check: Replacements are ideas; judge by context and content.';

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
  writeJson(root, join('scripts', 'checks', 'ja-check.json'), value);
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
  it('md内のwarn語 → warn行を出してexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const file = writeFile(root, 'a.md', `${WARN_WORD}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain(`${file}:1: ${WARN_WORD}`);
    expect(out.stdout).toContain('[warn]');
    expect(out.stdout).toContain(`${WARN_WORD} → replacement-warn`);
    expect(out.stdout).toContain(`(…[${WARN_WORD}]…)`);
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 1.');
    expect(out.stdout).not.toContain('ja-check: No findings.');
    expect(out.stdout).not.toContain('ja-check: No config.');
    const h1At = out.stdout.indexOf(JA_HEADER_1);
    expect(h1At).toBe(0);
  });

  it('(happy) exceptionが骨組みで行が骨組み → 報告せずにexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exception: ['骨組み'] });
    const file = writeFile(root, 'a.md', '骨組み\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).not.toContain('[warn]');
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(happy) exceptionがerror語の頭に1文字を加えた語で行がその語 → error語を報告せずにexit 0', () => {
    const root = fakeRoot();
    const extended = `x${ERROR_WORD}`;
    writeJaConfig(root, { ...validJaConfig(), exception: [extended] });
    const file = writeFile(root, 'a.md', `${extended}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(happy) exceptionが骨組みで行が骨 → 例外に一致しないためwarn行を出してexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exception: ['骨組み'] });
    const file = writeFile(root, 'a.md', `${WARN_WORD}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('[warn]');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 1.');
  });

  it('(happy) exceptionが入口で行が入り口 → 例外に一致しないためwarn語口の行を出してexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, {
      ...validJaConfig(),
      warn: { 口: 'replacement-warn' },
      exception: ['入口'],
    });
    const file = writeFile(root, 'a.md', '入り口\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('[warn]');
    expect(out.stdout).toContain('口 → replacement-warn');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 1.');
  });

  it('(happy) exceptionが骨組みで行が骨組みと骨 → 2つ目の骨を見落とさずにwarn行を1つ出してexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exception: ['骨組み'] });
    const file = writeFile(root, 'a.md', '骨組みと骨\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('[warn]');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 1.');
  });

  it('md内のerror語 → error行を出してexit 1', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const file = writeFile(root, 'a.md', `${ERROR_WORD}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain(`${file}:1: ${ERROR_WORD}`);
    expect(out.stdout).toContain('[error]');
    expect(out.stdout).toContain(`${ERROR_WORD} → replacement-error`);
    expect(out.stdout).toContain(`(…[${ERROR_WORD}]…)`);
    expect(out.stdout).toContain('ja-check: 1 files, error 1, warn 0.');
  });

  it('引数なし → サマリー行を出してexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const out = runJa(root, []);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 0 files, error 0, warn 0.');
  });

  it('読めないファイル → スキップしてサマリー行を出す', () => {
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

  it('ja-check.json自体のerror語 → 報告しない', () => {
    const root = fakeRoot();
    writeJaConfig(root, {
      ...validJaConfig(),
      error: { [ERROR_WORD]: `x${ERROR_WORD}y` },
    });
    const self = join(root, 'scripts', 'checks', 'ja-check.json');
    const out = runJa(root, [self]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
  });

  it('単独引用の error 語 → 報告しない（3 つの引用符）', () => {
    for (const quote of ["'", '`', '"']) {
      const root = fakeRoot();
      writeJaConfig(root, validJaConfig());
      const file = writeFile(root, 'a.md', `${quote}${ERROR_WORD}${quote}\n`);
      const out = runJa(root, [file]);
      expect(out.status).toBe(0);
      expect(out.stdout).not.toContain('[error]');
      expect(out.stdout).toContain('ja-check: No findings.');
      expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
    }
  });

  it('余分な文字付きの引用語 → 報告する', () => {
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

  it('前後が長い行 → 前後10文字に切り詰めて報告する', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const prefix = 'x'.repeat(15);
    const suffix = 'y'.repeat(15);
    const file = writeFile(root, 'a.md', `${prefix}${WARN_WORD}${suffix}\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).toContain('[warn]');
    expect(out.stdout).toContain(`(…${'x'.repeat(10)}[${WARN_WORD}]${'y'.repeat(10)}…)`);
    expect(out.stdout).not.toContain(prefix);
    expect(out.stdout).not.toContain(suffix);
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 1.');
  });
});

describe('ja-check exclude', () => {
  it('exclude が ROADMAP.md で引数が相対・絶対・./ → 報告せず exit 0', () => {
    for (const form of ['relative', 'absolute', 'dot']) {
      const root = fakeRoot();
      writeJaConfig(root, { ...validJaConfig(), exclude: ['ROADMAP.md'] });
      writeFile(root, 'ROADMAP.md', `${ERROR_WORD}\n`);
      const arg =
        form === 'relative'
          ? 'ROADMAP.md'
          : form === 'absolute'
            ? join(root, 'ROADMAP.md')
            : './ROADMAP.md';
      const out = runJa(root, [arg]);
      expect(out.status).toBe(0);
      expect(out.stdout).not.toContain('[error]');
      expect(out.stdout).toContain('ja-check: No findings.');
      expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
    }
  });

  it('(happy) excludeが**/affected/*.mdで行がcycles配下のaffected/01.mdのerror語 → 報告せずexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exclude: ['**/affected/*.md'] });
    const file = writeFile(
      root,
      join('cycles', '999-test', 'affected', '01.md'),
      `${ERROR_WORD}\n`,
    );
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

  it('(error) exclude または exception がない設定 → header の 2 行を出して exit 1', () => {
    for (const missing of ['exclude', 'exception'] as const) {
      const root = fakeRoot();
      const config = Object.fromEntries(
        Object.entries(validJaConfig()).filter(([key]) => key !== missing),
      );
      writeJaConfig(root, config);
      const file = writeFile(root, 'a.md', 'ok\n');
      const out = runJa(root, [file]);
      expect(out.status).toBe(1);
      expect(out.stdout).toContain(JA_HEADER_1);
      expect(out.stdout).toContain(JA_HEADER_2);
    }
  });

  it('(error) exclude または exception が配列でない設定 → header の 2 行を出して exit 1', () => {
    for (const field of ['exclude', 'exception'] as const) {
      const root = fakeRoot();
      writeJaConfig(root, { ...validJaConfig(), [field]: 'x' });
      const file = writeFile(root, 'a.md', 'ok\n');
      const out = runJa(root, [file]);
      expect(out.status).toBe(1);
      expect(out.stdout).toContain(JA_HEADER_1);
      expect(out.stdout).toContain(JA_HEADER_2);
    }
  });

  it('(error) exclude または exception の要素が文字列でない設定 → header の 2 行を出して exit 1', () => {
    for (const field of ['exclude', 'exception'] as const) {
      const root = fakeRoot();
      writeJaConfig(root, { ...validJaConfig(), [field]: [1] });
      const file = writeFile(root, 'a.md', 'ok\n');
      const out = runJa(root, [file]);
      expect(out.status).toBe(1);
      expect(out.stdout).toContain(JA_HEADER_1);
      expect(out.stdout).toContain(JA_HEADER_2);
    }
  });
});

describe('ja-check', () => {
  it('該当なしのmd → No findings行を出してexit 0', () => {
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

  it('設定なし → No config行をサマリーより前に出してexit 0', () => {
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

  it('壊れた設定 → exit 1', () => {
    const root = fakeRoot();
    writeFile(root, join('scripts', 'checks', 'ja-check.json'), '{not json');
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stderr).toContain('is not valid JSON');
    expect(out.stdout).not.toContain('files, error');
    expect(out.stdout).not.toContain('ja-check: No findings.');
  });

  it('キーや値の型が誤った設定 → exit 1', () => {
    for (const bad of [
      { error: 'x', warn: {} },
      { error: { a: 1 }, warn: {}, extra: {} },
    ]) {
      const root = fakeRoot();
      writeFile(root, join('scripts', 'checks', 'ja-check.json'), JSON.stringify(bad));
      const file = writeFile(root, 'a.md', 'ok\n');
      const out = runJa(root, [file]);
      expect(out.status).toBe(1);
      expect(out.stdout).toContain(JA_HEADER_1);
      expect(out.stdout).toContain(JA_HEADER_2);
      expect(out.stderr).toContain('is not valid JSON');
      expect(out.stdout).not.toContain('files, error');
      expect(out.stdout).not.toContain('ja-check: No findings.');
    }
  });

  it('頂点が非レコードの設定 → 冒頭2行を出してexit 1', () => {
    for (const bad of [null, [], 'x'] as const) {
      const root = fakeRoot();
      writeFile(root, join('scripts', 'checks', 'ja-check.json'), JSON.stringify(bad));
      const file = writeFile(root, 'a.md', 'ok\n');
      const out = runJa(root, [file]);
      expect(out.status).toBe(1);
      expect(out.stdout).toContain(JA_HEADER_1);
      expect(out.stdout).toContain(JA_HEADER_2);
    }
  });
});

const SUPPRESSION_SCRIPT = join(process.cwd(), 'scripts', 'checks', 'suppression-check.mjs');

function runCli(
  root: string,
  args: readonly string[],
): { status: number; stdout: string; stderr: string } {
  const result = spawnSync('node', [SUPPRESSION_SCRIPT, ...args], { encoding: 'utf8', cwd: root });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function writeAllow(root: string, entries: unknown): void {
  writeJson(root, join('scripts', 'checks', 'suppression-check.json'), { allow: entries });
}

function writeAllowedTree(root: string): void {
  writeAllow(root, [{ path: 'a.ts', rules: ['max-params'] }]);
  writeFile(
    root,
    'a.ts',
    '// Reason: owner approved\n// eslint-disable-next-line max-params -- x\n',
  );
}

function writeViolationTree(root: string): void {
  writeAllow(root, []);
  writeFile(root, 'a.ts', '// eslint-disable-next-line max-params -- x\n');
}

function writeTwoViolations(root: string): void {
  writeViolationTree(root);
  writeFile(root, 'b.ts', '// @ts-expect-error\n');
}

const SUPPRESSION_HEADER_1 =
  'suppression-check: Report to the owner. A suppressed rule is a bypass unless the whitelist and the Reason line allow it.';
const SUPPRESSION_HEADER_2 = 'suppression-check: Fix the code, or ask the owner to allow it.';

describe('suppression-check cli', () => {
  it('cli: error 知らない --flag → exit 1 と stderr', () => {
    for (const flag of ['--unknown', '--report=x', '--']) {
      const root = fakeRoot();
      writeAllow(root, []);
      const out = runCli(root, [flag]);
      expect(out.status).toBe(1);
      expect(out.stderr).toContain('suppression-check: unknown argument');
    }
  });

  it('cli: boundary 対象外の拡張子 → 飛ばす', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    writeFile(root, 'a.md', '// eslint-disable-next-line max-params -- x\n');
    const out = runCli(root, ['a.md']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('0 files');
  });

  it('cli: boundary 存在しないパス → 飛ばす', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    const out = runCli(root, ['missing.ts']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('0 files');
  });

  it('cli: error ディレクトリのパス → exit 1 と stderr', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    writeFile(root, 'sub/a.ts', 'ok\n');
    const out = runCli(root, ['sub']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('not a file');
  });

  it('cli: happy パスなし → 全体を集める', () => {
    const root = fakeRoot();
    writeViolationTree(root);
    const out = runCli(root, []);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('a.ts:1:');
  });

  it('cli: happy 2 つのコードファイルと対象外のパスを 1 回で渡す → 2 件の行、件数、exit 1', () => {
    const root = fakeRoot();
    writeTwoViolations(root);
    writeFile(root, 'c.md', '// eslint-disable-next-line max-params -- x\n');

    const first = runCli(root, ['a.ts', 'b.ts', 'c.md', 'missing.ts']);
    expect(first.status).toBe(1);
    expect(first.stdout).toContain(
      'a.ts:1: eslint-disable-next-line [eslint] max-params not allowed',
    );
    expect(first.stdout).toContain('b.ts:1: @ts-expect-error [tsc] all not allowed');
    expect(first.stdout).toContain('suppression-check: 2 files, 2 violations, 0 allowed.');
    expect(first.stdout.indexOf('a.ts:1:')).toBeLessThan(first.stdout.indexOf('b.ts:1:'));

    const reversed = runCli(root, ['b.ts', 'a.ts']);
    expect(reversed.status).toBe(1);
    expect(reversed.stdout).toContain('suppression-check: 2 files, 2 violations, 0 allowed.');
    expect(reversed.stdout.indexOf('a.ts:1:')).toBeLessThan(reversed.stdout.indexOf('b.ts:1:'));
  });
});

describe('suppression-check display', () => {
  it('display: happy ホワイトリストにない → not allowed の行と件数、exit 1', () => {
    const root = fakeRoot();
    writeViolationTree(root);
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(SUPPRESSION_HEADER_1);
    expect(out.stdout).toContain(SUPPRESSION_HEADER_2);
    expect(out.stdout).toContain(
      'a.ts:1: eslint-disable-next-line [eslint] max-params not allowed',
    );
    expect(out.stdout).toContain('suppression-check: 1 files, 1 violations, 0 allowed.');
  });

  it('display: happy 項目は当たるが Reason がない → no Reason line の行と件数、exit 1', () => {
    const root = fakeRoot();
    writeAllow(root, [{ path: 'a.ts', rules: ['max-params'] }]);
    writeFile(root, 'a.ts', 'const x = 1;\n// eslint-disable-next-line max-params -- x\n');
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('no Reason line: add // Reason: above');
    expect(out.stdout).toContain('suppression-check: 1 files, 1 violations, 0 allowed.');
  });

  it('display: happy すべて許可 → No findings. と件数、exit 0', () => {
    const root = fakeRoot();
    writeAllowedTree(root);
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('No findings.');
    expect(out.stdout).toContain('suppression-check: 1 files, 0 violations, 1 allowed.');
  });

  it('display: empty 抑制なし → No findings. と件数', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    writeFile(root, 'a.ts', 'const x = 1;\n');
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('No findings.');
    expect(out.stdout).toContain('suppression-check: 1 files, 0 violations, 0 allowed.');
  });

  it('display: happy ルールなし → all と書く', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    writeFile(root, 'a.ts', '// @ts-expect-error\n');
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('a.ts:1: @ts-expect-error [tsc] all not allowed');
  });

  it('display: happy --report で許可済み → allowed の行', () => {
    const root = fakeRoot();
    writeAllowedTree(root);
    const out = runCli(root, ['--report', 'a.ts']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('a.ts:2: eslint-disable-next-line [eslint] max-params allowed');
  });

  it('display: error 設定が壊れている → stderr と exit 1', () => {
    const root = fakeRoot();
    writeFile(root, join('scripts', 'checks', 'suppression-check.json'), '{not json');
    writeFile(root, 'a.ts', 'const x = 1;\n');
    const out = runCli(root, ['a.ts']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('suppression-check:');
  });
});

const TYPECHECK_SCRIPT = join(process.cwd(), 'scripts', 'checks', 'typecheck.mjs');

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

describe('typecheck', () => {
  it('一覧の全部に tsconfig がある → どの範囲も ok の行を出す', () => {
    const scope = '.pi';
    const rootName = 'root';
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    writeScopes(root, [scope]);
    const out = runTypecheck(root);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(statusLine(rootName, OK));
    expect(out.stdout).toContain(statusLine(scope, OK));
    expect(out.stdout).toContain(join(root, 'tsconfig.json'));
    expect(out.stdout).toContain(join(root, scope, 'tsconfig.json'));
  });

  it('1 つの範囲が失敗する → その範囲だけ failed の行を出す', () => {
    const scope = '.pi';
    const rootName = 'root';
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    writeScopes(root, [scope]);
    const out = runTypecheck(root, { STUB_FAIL: scope });
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(statusLine(rootName, OK));
    expect(out.stdout).toContain(statusLine(scope, FAILED));
  });

  it('一覧にある範囲でも tsconfig が無ければ、その行を出さない', () => {
    const scope = '.pi';
    const missing = '.opencode';
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    writeScopes(root, [scope, missing]);
    const out = runTypecheck(root);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(statusLine(scope, OK));
    expect(out.stdout).not.toContain(missing);
  });

  it('一覧が空、または一覧のファイルが無い → root の行だけを出し、exit 0', () => {
    const scope = '.pi';
    const rootName = 'root';
    for (const form of ['empty', 'missing']) {
      const root = fakeRoot();
      stubTsc(root);
      writeFile(root, 'tsconfig.json', '{}');
      writeFile(root, join(scope, 'tsconfig.json'), '{}');
      if (form === 'empty') writeScopes(root, []);
      const out = runTypecheck(root);
      expect(out.status).toBe(0);
      expect(out.stdout).toContain(statusLine(rootName, OK));
      expect(out.stdout).not.toContain(scope);
    }
  });

  it('scopes.json が JSON でない → exit 1 と理由の行', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join('scripts', 'checks', 'scopes.json'), '{not json');
    const out = runTypecheck(root);
    expect(out.status).toBe(1);
    expect(`${out.stdout}\n${out.stderr}`).toContain(INVALID_LIST_LINE);
  });
});

const STAGED_SCRIPT = join(process.cwd(), 'scripts', 'checks', 'typecheck-staged.mjs');
const STUB_MARK = 'stub -p';

interface StagedRunOut {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runStaged(root: string, args: readonly string[]): StagedRunOut {
  const result = spawnSync('node', [STAGED_SCRIPT, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, STUB_FAIL: '' },
  });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

describe('typecheck-staged', () => {
  it('対象が無い → exit 0', () => {
    const root = fakeRoot();
    stubTsc(root);
    expect(runStaged(root, []).status).toBe(0);
  });

  it('a.ts は対象で、a.md は対象外', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    const ts = writeFile(root, 'a.ts');
    const tsOut = runStaged(root, [ts]);
    expect(tsOut.status).toBe(0);
    expect(tsOut.stdout).toContain(STUB_MARK);
    const mdRoot = fakeRoot();
    stubTsc(mdRoot);
    // tsconfig が無いと .md の除外と tsconfig の欠落を区別できないため置く
    writeFile(mdRoot, 'tsconfig.json', '{}');
    const md = writeFile(mdRoot, 'a.md', '# hi\n');
    const mdOut = runStaged(mdRoot, [md]);
    expect(mdOut.status).toBe(0);
    expect(mdOut.stdout).not.toContain(STUB_MARK);
  });

  it('一覧に .pi があるツリー → .pi の下は .pi の範囲で回る', () => {
    const scope = '.pi';
    const root = fakeRoot();
    stubTsc(root);
    // ルートの tsconfig は置かない。.pi の tsconfig だけがある
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    const target = writeFile(root, join(scope, 'extensions', 'a.ts'));
    writeScopes(root, [scope]);
    const out = runStaged(root, [target]);
    expect(out.status).toBe(0);
    // 一時 tsconfig は .pi の下に置かれる（`-p` のパスに .pi が入る）
    expect(out.stdout).toContain(join(root, scope));
  });

  it('一覧に .pi が無ければ root の範囲で回る', () => {
    const scope = '.pi';
    const other = '.opencode';
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    const target = writeFile(root, join(scope, 'a.ts'));
    writeScopes(root, [other]);
    const out = runStaged(root, [target]);
    expect(out.status).toBe(0);
    // 一時 tsconfig は root の下に置かれる（`-p` のパスに .pi が入らない）
    expect(out.stdout).toContain(STUB_MARK);
    expect(out.stdout).not.toContain(join(root, scope));
  });

  it('typecheck-staged: happy 一時 tsconfig の名前 → 時刻を含まない', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    const ts = writeFile(root, 'a.ts');
    const out = runStaged(root, [ts]);
    expect(out.status).toBe(0);
    const line = out.stdout.split('\n').find((l) => l.startsWith(STUB_MARK));
    const path = line?.slice(STUB_MARK.length).trim() ?? '';
    expect(path).toMatch(/\.typecheck-staged-[0-9a-z]*\.json$/);
  });
});

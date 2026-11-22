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
  it('(happy) md内のwarn語 → warn行を出してexit 0', () => {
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

  it('(happy) exceptionが骨組みで行が骨 → warn行を出してexit 0', () => {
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

  it('(happy) exceptionが入口で行が入り口 → warn語「口」の行を出してexit 0', () => {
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

  it('(happy) exceptionが骨組みで行が骨組みと骨 → warn行を1つ出してexit 0', () => {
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

  it('(error) md内のerror語 → error行を出してexit 1', () => {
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
    const self = join(root, 'scripts', 'checks', 'ja-check.json');
    const out = runJa(root, [self]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
  });

  it('(happy) error語を単一引用符で囲んだ行 → 報告せずにexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const file = writeFile(root, 'a.md', `'${ERROR_WORD}'\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(happy) error語をバッククォートで囲んだ行 → 報告せずにexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const file = writeFile(root, 'a.md', `\`${ERROR_WORD}\`\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(happy) error語を二重引用符で囲んだ行 → 報告せずにexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, validJaConfig());
    const file = writeFile(root, 'a.md', `"${ERROR_WORD}"\n`);
    const out = runJa(root, [file]);
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(happy) 引用語の前後に文字がある行 → warn行を出してexit 0', () => {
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

  it('(happy) 前後が長い行 → 前後10文字に切り詰めたwarn行を出してexit 0', () => {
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

  it('(happy) excludeがROADMAP.mdで引数が絶対パス → 報告せずにexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exclude: ['ROADMAP.md'] });
    writeFile(root, 'ROADMAP.md', `${ERROR_WORD}\n`);
    const out = runJa(root, [join(root, 'ROADMAP.md')]);
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(happy) excludeがROADMAP.mdで引数が./付き → 報告せずにexit 0', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exclude: ['ROADMAP.md'] });
    writeFile(root, 'ROADMAP.md', `${ERROR_WORD}\n`);
    const out = runJa(root, ['./ROADMAP.md']);
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain('[error]');
    expect(out.stdout).toContain('ja-check: No findings.');
    expect(out.stdout).toContain('ja-check: 1 files, error 0, warn 0.');
  });

  it('(happy) excludeが**/affected/*.mdで行がcycles配下のaffected/01.mdのerror語 → 報告せずにexit 0', () => {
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

  it('(error) exceptionがない設定 → headerの2行を出してexit 1', () => {
    const root = fakeRoot();
    const config = Object.fromEntries(
      Object.entries(validJaConfig()).filter(([key]) => key !== 'exception'),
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

  it('(error) exceptionが配列でない設定 → headerの2行を出してexit 1', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exception: 'x' });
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

  it('(error) exceptionの要素が文字列でない設定 → headerの2行を出してexit 1', () => {
    const root = fakeRoot();
    writeJaConfig(root, { ...validJaConfig(), exception: [1] });
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
  });
});

describe('ja-check', () => {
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

  it('(error) errorが文字列の設定 → exit 1', () => {
    const root = fakeRoot();
    writeFile(
      root,
      join('scripts', 'checks', 'ja-check.json'),
      JSON.stringify({ error: 'x', warn: {} }),
    );
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
    expect(out.stderr).toContain('is not valid JSON');
    expect(out.stdout).not.toContain('files, error');
    expect(out.stdout).not.toContain('ja-check: No findings.');
  });

  it('(error) errorの値が数値で余分な欄がある設定 → exit 1', () => {
    const root = fakeRoot();
    writeFile(
      root,
      join('scripts', 'checks', 'ja-check.json'),
      JSON.stringify({ error: { a: 1 }, warn: {}, extra: {} }),
    );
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
    writeFile(root, join('scripts', 'checks', 'ja-check.json'), JSON.stringify(null));
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
  });

  it('(error) 頂点が配列の設定 → 冒頭2行を出してexit 1', () => {
    const root = fakeRoot();
    writeFile(root, join('scripts', 'checks', 'ja-check.json'), JSON.stringify([]));
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
  });

  it('(error) 頂点が文字列の設定 → 冒頭2行を出してexit 1', () => {
    const root = fakeRoot();
    writeFile(root, join('scripts', 'checks', 'ja-check.json'), JSON.stringify('x'));
    const file = writeFile(root, 'a.md', 'ok\n');
    const out = runJa(root, [file]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(JA_HEADER_1);
    expect(out.stdout).toContain(JA_HEADER_2);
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
  it('(error) --unknownを渡す → exit 1とstderr', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    const out = runCli(root, ['--unknown']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('suppression-check: unknown argument');
  });

  it('(error) --report=xを渡す → exit 1とstderr', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    const out = runCli(root, ['--report=x']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('suppression-check: unknown argument');
  });

  it('(error) --を渡す → exit 1とstderr', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    const out = runCli(root, ['--']);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('suppression-check: unknown argument');
  });

  it('(boundary) 対象外の拡張子を渡す → 飛ばしてexit 0', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    writeFile(root, 'a.md', '// eslint-disable-next-line max-params -- x\n');
    const out = runCli(root, ['a.md']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('0 files');
  });

  it('(boundary) 存在しないパスを渡す → 飛ばしてexit 0', () => {
    const root = fakeRoot();
    writeAllow(root, []);
    const out = runCli(root, ['missing.ts']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('0 files');
  });

  it('(error) ディレクトリのパスを渡す → exit 1とstderr', () => {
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

  it('(happy) 複数パスを順序通りに渡す → 行を並べ替えて2件出してexit 1', () => {
    const root = fakeRoot();
    writeTwoViolations(root);
    writeFile(root, 'c.md', '// eslint-disable-next-line max-params -- x\n');
    const out = runCli(root, ['a.ts', 'b.ts', 'c.md', 'missing.ts']);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(
      'a.ts:1: eslint-disable-next-line [eslint] max-params not allowed',
    );
    expect(out.stdout).toContain('b.ts:1: @ts-expect-error [tsc] all not allowed');
    expect(out.stdout).toContain('suppression-check: 2 files, 2 violations, 0 allowed.');
    expect(out.stdout.indexOf('a.ts:1:')).toBeLessThan(out.stdout.indexOf('b.ts:1:'));
  });

  it('(happy) 複数パスを逆順に渡す → 行を並べ替えて2件出してexit 1', () => {
    const root = fakeRoot();
    writeTwoViolations(root);
    const out = runCli(root, ['b.ts', 'a.ts']);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('suppression-check: 2 files, 2 violations, 0 allowed.');
    expect(out.stdout.indexOf('a.ts:1:')).toBeLessThan(out.stdout.indexOf('b.ts:1:'));
  });
});

describe('suppression-check display', () => {
  it('(happy) ホワイトリストにない抑制 → not allowedの行と件数を出してexit 1', () => {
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

  it('(happy) 項目は当たるがReasonがない抑制 → no Reason lineの行と件数を出してexit 1', () => {
    const root = fakeRoot();
    writeAllow(root, [{ path: 'a.ts', rules: ['max-params'] }]);
    writeFile(root, 'a.ts', 'const x = 1;\n// eslint-disable-next-line max-params -- x\n');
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
    writeFile(root, 'a.ts', '// @ts-expect-error\n');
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

  it('(error) 設定が壊れている → stderrを出してexit 1', () => {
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
  it('(happy) 一覧の全部にtsconfigがある → どの範囲もokの行を出してexit 0', () => {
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

  it('(error) 1つの範囲が失敗する → その範囲だけfailedの行を出してexit 1', () => {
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

  it('(boundary) 一覧の範囲にtsconfigがない → その行を出さずにexit 0', () => {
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

  it('(empty) 一覧が空 → rootの行だけを出してexit 0', () => {
    const scope = '.pi';
    const rootName = 'root';
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    writeScopes(root, []);
    const out = runTypecheck(root);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(statusLine(rootName, OK));
    expect(out.stdout).not.toContain(scope);
  });

  it('(empty) 一覧のファイルが無い → rootの行だけを出してexit 0', () => {
    const scope = '.pi';
    const rootName = 'root';
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join(scope, 'tsconfig.json'), '{}');
    const out = runTypecheck(root);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(statusLine(rootName, OK));
    expect(out.stdout).not.toContain(scope);
  });

  it('(error) scopes.jsonがJSONでない → exit 1と理由の行', () => {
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
  it('(empty) 対象が無い → exit 0', () => {
    const root = fakeRoot();
    stubTsc(root);
    expect(runStaged(root, []).status).toBe(0);
  });

  it('(happy) a.tsを渡す → stubを回してexit 0', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    const ts = writeFile(root, 'a.ts');
    const out = runStaged(root, [ts]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(STUB_MARK);
  });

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

  it('(happy) 一覧に.piがあるツリー → .pi下の対象を.piの範囲で回してexit 0', () => {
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

  it('(happy) 一覧に.piがないツリー → .pi下の対象をrootの範囲で回してexit 0', () => {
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

  it('(happy) 一時tsconfigの名前 → 時刻を含まない', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    const ts = writeFile(root, 'a.ts');
    const out = runStaged(root, [ts]);
    expect(out.status).toBe(0);
    const line = out.stdout.split('\n').find((l) => l.startsWith(STUB_MARK));
    const path = line?.slice(STUB_MARK.length).trim() ?? '';
    expect(path).toMatch(/\.typecheck-staged-[0-9a-z]*\.json$/);
    // 数字列だけの時刻（Date.now などの10進）は混ぜない
    expect(path).not.toMatch(/-[0-9]+\.json$/);
  });
});

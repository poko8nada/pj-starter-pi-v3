/**
 * `harness-sync` の入口 `index.mjs` を子プロセスとして実行し、通し（copy、missing、終了コード、3 種のエラー、same、install、`--run`）を試す。
 *
 * 細かい分岐は `collect`、`list`、`path`、`diff`、`display` の単体で見る。
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COPY,
  MISSING,
  RUN_FLAG,
  countLine,
  fakeRoot,
  indented,
  pullLine,
  pushLine,
  sameLine,
  writeFile,
  writeJson,
} from '../../test/scripts.fixture.ts';
import { installLine } from './harness-sync.fixture.ts';

const SCRIPT = join(process.cwd(), 'scripts', 'harness-sync', 'index.mjs');

interface RunOut {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function run(args: readonly string[], cwd?: string, env?: Record<string, string>): RunOut {
  const result = spawnSync('node', [SCRIPT, ...args], {
    encoding: 'utf8',
    cwd: cwd ?? process.cwd(),
    env: { ...process.env, ...env },
  });
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function writeList(
  root: string,
  starter: string,
  copy: readonly string[] = ['.pi'],
  push: readonly string[] = ['.pi'],
): void {
  writeJson(root, 'scripts/harness-sync/setting.json', { starter, copy, push });
}

/** 元と先の 2 つを作り、先に一覧と相手のパスを置く */
function pair(
  copy: readonly string[] = ['.pi'],
  push: readonly string[] = ['.pi'],
): { readonly origin: string; readonly local: string } {
  const origin = fakeRoot();
  const local = fakeRoot();
  writeList(local, origin, copy, push);
  return { origin, local };
}

function errorLines(out: RunOut): string[] {
  return out.stderr.trim().split('\n');
}

/** ツリー全体の写し（パスの相対 → 中身）。エラー時に何も書いていないことの照合に使う */
function snapTree(root: string): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') {
        continue;
      }
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        out[relative(root, full).split(sep).join('/')] = readFileSync(full, 'utf8');
      }
    }
  };
  walk(root);
  return out;
}

describe('harness main', () => {
  it('(happy) 中身違いの同じパス → copy に出て exit 0', () => {
    const { origin, local } = pair();
    const rel = '.pi/a.ts';
    writeFile(origin, rel, 'B\n');
    writeFile(local, rel, 'A\n');
    const out = run(['pull'], local);
    expect(out.status).toBe(0);
    expect(out.stderr).toBe('');
    expect(out.stdout).toContain(pullLine(origin, local));
    expect(out.stdout).toContain(countLine(COPY, [rel].length));
    expect(out.stdout).toContain(indented(rel));
    expect(out.stdout).toContain('missing: none');
  });

  it('(happy) 元に無いパス → missing に出て exit 1', () => {
    const rel = '.pi/a.ts';
    const { local } = pair([rel], [rel]);
    const out = run(['pull'], local);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(countLine(MISSING, [rel].length));
    expect(out.stdout).toContain(indented(rel));
    expect(out.stdout).toContain('copy: none');
  });

  it('(empty) 両側のパスが空 → 0 行で exit 0', () => {
    const { origin, local } = pair();
    mkdirSync(join(origin, '.pi'), { recursive: true });
    mkdirSync(join(local, '.pi'), { recursive: true });
    const out = run(['pull'], local);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('copy: none');
  });

  it('(happy) pull の一覧 → 向きの一覧だけを読む', () => {
    const { origin, local } = pair(['.pi/a.ts'], ['.pi/b.ts']);
    writeFile(origin, '.pi/a.ts', 'a\n');
    writeFile(origin, '.pi/b.ts', 'b\n');
    const pullOut = run(['pull'], local);
    expect(pullOut.status).toBe(0);
    expect(pullOut.stdout).toContain(indented('.pi/a.ts'));
    expect(pullOut.stdout).not.toContain(indented('.pi/b.ts'));
  });

  it('(happy) push の一覧 → 向きの一覧だけを読む', () => {
    const { local: pushLocal } = pair(['.pi/a.ts'], ['.pi/b.ts']);
    writeFile(pushLocal, '.pi/a.ts', 'a\n');
    writeFile(pushLocal, '.pi/b.ts', 'b\n');
    const pushOut = run(['push'], pushLocal);
    expect(pushOut.status).toBe(0);
    expect(pushOut.stdout).toContain(indented('.pi/b.ts'));
    expect(pushOut.stdout).not.toContain(indented('.pi/a.ts'));
  });
});

describe('harness errors', () => {
  it('(error) copy が配列でない → 1 行で exit 1', () => {
    const origin = fakeRoot();
    const local = fakeRoot();
    writeJson(local, 'scripts/harness-sync/setting.json', {
      starter: origin,
      copy: 'x',
      push: [],
    });
    const out = run(['pull'], local);
    expect(out.status).toBe(1);
    expect(out.stdout).toBe('');
    expect(errorLines(out)).toHaveLength(1);
  });

  it('(error) starter の指すパスが無い → 1 行で exit 1', () => {
    const local = fakeRoot();
    writeList(local, join(local, 'no-such-starter'));
    writeFile(local, '.pi/a.ts', 'A\n');
    const out = run(['pull'], local);
    expect(out.status).toBe(1);
    expect(out.stdout).toBe('');
    expect(errorLines(out)).toHaveLength(1);
  });

  it('(error) 向きが無い → 1 行で exit 1', () => {
    const { local } = pair();
    const out = run([], local);
    expect(out.status).toBe(1);
    expect(out.stdout).toBe('');
    expect(errorLines(out)).toHaveLength(1);
  });
});

describe('harness starter', () => {
  it('(happy) starter が自身を指す → same の 1 行が出る', () => {
    const local = fakeRoot();
    const origin = fakeRoot();
    writeList(local, local);
    writeFile(local, '.pi/a.ts', 'A\n');
    writeFile(origin, '.pi/a.ts', 'B\n');
    const beforeLocal = snapTree(local);
    const beforeOrigin = snapTree(origin);
    const out = run(['pull'], local);
    expect(out.status).toBe(0);
    expect(out.stdout.trim().split('\n')).toHaveLength(1);
    expect(out.stdout).toContain(sameLine(local));
    expect(snapTree(local)).toEqual(beforeLocal);
    expect(snapTree(origin)).toEqual(beforeOrigin);
  });
});

describe('harness setting', () => {
  it('(happy) 実設定の一覧で pull --run → 依存と設定は写さない', () => {
    const setting: Record<string, unknown> = JSON.parse(
      readFileSync(join(process.cwd(), 'scripts', 'harness-sync', 'setting.json'), 'utf8'),
    );
    const copy = stringsOf(setting['copy']);
    const { origin, local } = pair(copy, stringsOf(setting['push']));
    for (const pattern of copy) {
      writeFile(origin, aPathFor(pattern), `from ${pattern}\n`);
    }
    const kept = ['package.json', 'pnpm-lock.yaml', 'mutator.config.ts'];
    for (const rel of kept) {
      writeFile(origin, rel, `starter ${rel}\n`);
      writeFile(local, rel, `product ${rel}\n`);
    }
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    for (const pattern of copy) {
      expect(readFileSync(join(local, aPathFor(pattern)), 'utf8')).toBe(`from ${pattern}\n`);
    }
    for (const rel of kept) {
      expect(readFileSync(join(local, rel), 'utf8')).toBe(`product ${rel}\n`);
    }
  });
});

/** 設定の 1 項目から、文字列だけを取り出す */
function stringsOf(value: unknown): string[] {
  const out: string[] = [];
  if (!Array.isArray(value)) {
    return out;
  }
  for (const entry of value) {
    if (typeof entry === 'string') {
      out.push(entry);
    }
  }
  return out;
}

/** 一覧の 1 項目から、偽ツリーに置く 1 つのパスを作る */
function aPathFor(pattern: string): string {
  if (pattern.includes('*')) {
    return pattern.replaceAll('*', 'x');
  }
  return /\.[a-z]+$/.test(pattern) ? pattern : `${pattern}/a.ts`;
}

describe('harness apply (--run)', () => {
  it('(happy) pull --run → 写す', () => {
    const rels = ['.pi/a.ts', '.pi/extra.ts'];
    const { origin, local } = pair(rels, rels);
    writeFile(origin, '.pi/a.ts', 'B\n');
    writeFile(origin, '.pi/extra.ts', 'extra\n');
    writeFile(local, '.pi/a.ts', 'A\n');
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(countLine(COPY, rels.length));
    expect(readFileSync(join(local, '.pi', 'a.ts'), 'utf8')).toBe('B\n');
    expect(readFileSync(join(local, '.pi', 'extra.ts'), 'utf8')).toBe('extra\n');
    expect(readFileSync(join(origin, '.pi', 'a.ts'), 'utf8')).toBe('B\n');
  });

  it('(happy) pull --run → プロダクトの依存と設定は写さない', () => {
    const { origin, local } = pair(['.pi/a.ts'], ['.pi/a.ts']);
    const kept = ['package.json', 'pnpm-lock.yaml', 'mutator.config.ts'];
    for (const rel of kept) {
      writeFile(origin, rel, `starter ${rel}\n`);
      writeFile(local, rel, `product ${rel}\n`);
    }
    writeFile(origin, '.pi/a.ts', 'B\n');
    writeFile(local, '.pi/a.ts', 'A\n');
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(readFileSync(join(local, '.pi', 'a.ts'), 'utf8')).toBe('B\n');
    for (const rel of kept) {
      expect(readFileSync(join(local, rel), 'utf8')).toBe(`product ${rel}\n`);
    }
  });

  it('(happy) push --run → originに写して exit 0', () => {
    const { origin, local } = pair(['.pi/a.ts'], ['.pi/a.ts', '.pi/extra.ts']);
    writeFile(local, '.pi/a.ts', 'A\n');
    writeFile(local, '.pi/extra.ts', 'extra\n');
    writeFile(origin, '.pi/a.ts', 'B\n');
    const out = run(['push', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(pushLine(local, origin));
    expect(readFileSync(join(origin, '.pi', 'a.ts'), 'utf8')).toBe('A\n');
    expect(readFileSync(join(origin, '.pi', 'extra.ts'), 'utf8')).toBe('extra\n');
    expect(readFileSync(join(local, '.pi', 'a.ts'), 'utf8')).toBe('A\n');
  });
});

/** install の確認に使う、`.pi/package.json` を持つ元と、中身の違う `.pi/a.ts` を持つ先 */
function piTree(): { readonly origin: string; readonly local: string } {
  const { origin, local } = pair();
  writeFile(origin, '.pi/a.ts', 'B\n');
  writeFile(local, '.pi/a.ts', 'A\n');
  writeFile(origin, '.pi/package.json', '{}');
  return { origin, local };
}

describe('harness install', () => {
  it('(happy) 元に .pi/package.json がある pull → install: .pi の行が出る', () => {
    const { local } = piTree();
    const out = run(['pull'], local);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(installLine('.pi'));
  });

  it('(happy) 元に .pi/package.json がある pull --run → install: .pi の行が出る', () => {
    const { local } = piTree();
    const out = run(['pull', RUN_FLAG], local);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(installLine('.pi'));
  });
});

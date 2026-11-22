/**
 * `harness-sync` の振る舞いを通しで試す。
 *
 * `index` は子プロセスとして実行して通し（copy、missing、終了コード、3 種のエラー、same、`--run`）だけを見る。
 * `collect` は fake root で集め、`list` は fake root で一覧を読み、`resolveStarter` は存在を確認して `self` か `other` を返す。
 * 細かい分岐は `path`、`diff`、`display` の単体で見る。
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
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
} from '../test/scripts.fixture.ts';
import { tempDir } from '../test/temp-dir.ts';
import { collect } from './harness-sync/collect/index.mjs';
import { readList } from './harness-sync/list/index.mjs';
import { resolveStarter, toHome } from './harness-sync/path/index.mjs';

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
    expect(out.stdout).toContain('no files missing');
  });

  it('(happy) 元に無いパス → missing に出て exit 1', () => {
    const rel = '.pi/a.ts';
    const { local } = pair([rel], [rel]);
    const out = run(['pull'], local);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(countLine(MISSING, [rel].length));
    expect(out.stdout).toContain(indented(rel));
    expect(out.stdout).toContain('no files to copy');
  });

  it('(empty) 両側のパスが空 → copy は 0 行で exit 0', () => {
    const { origin, local } = pair();
    mkdirSync(join(origin, '.pi'), { recursive: true });
    mkdirSync(join(local, '.pi'), { recursive: true });
    const out = run(['pull'], local);
    expect(out.status).toBe(0);
  });

  it('(happy) pull と push で一覧を変える → 向きの一覧だけを読む', () => {
    const { origin, local } = pair(['.pi/a.ts'], ['.pi/b.ts']);
    writeFile(origin, '.pi/a.ts', 'a\n');
    writeFile(origin, '.pi/b.ts', 'b\n');
    const pullOut = run(['pull'], local);
    expect(pullOut.status).toBe(0);
    expect(pullOut.stdout).toContain(indented('.pi/a.ts'));
    expect(pullOut.stdout).not.toContain(indented('.pi/b.ts'));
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

  it('(happy) push --run → 逆の向きで同じ結果になる', () => {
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

describe('collect', () => {
  it('(happy) 一覧の項目がコピー元にだけある → paths にそのパスが入る', () => {
    const root = fakeRoot();
    const rel = '.pi/a.ts';
    writeFile(root, rel);
    const got = collect(root, [rel]);
    expect(got.paths).toEqual([rel]);
    expect(got.missing).toEqual([]);
  });

  it('(empty) 一致 0 件の glob → missing にその項目が入る', () => {
    const root = fakeRoot();
    mkdirSync(join(root, '.pi'), { recursive: true });
    const pattern = '.pi/*.nomatch';
    const got = collect(root, [pattern]);
    expect(got.paths).toEqual([]);
    expect(got.missing).toEqual([pattern]);
  });

  it('(happy) node_modules と .git の中のファイル → paths に入らない', () => {
    const root = fakeRoot();
    writeFile(root, '.pi/a.ts', 'x\n');
    writeFile(root, '.pi/node_modules/b.js', 'x\n');
    writeFile(root, '.pi/.git/c.js', 'x\n');
    const got = collect(root, ['.pi']);
    expect(got.paths).toEqual(['.pi/a.ts']);
    expect(got.missing).toEqual([]);
  });

  it('(happy) ディレクトリの項目 → その下のファイルが paths に入る', () => {
    const root = fakeRoot();
    writeFile(root, '.pi/a.ts', 'a\n');
    writeFile(root, '.pi/sub/b.ts', 'b\n');
    const got = collect(root, ['.pi']);
    expect(got.paths).toEqual(['.pi/a.ts', '.pi/sub/b.ts']);
    expect(got.missing).toEqual([]);
  });

  it('(happy) 同じパスが 2 つの項目から出る → paths で 1 つになる', () => {
    const root = fakeRoot();
    const rel = '.pi/a.ts';
    writeFile(root, rel);
    const got = collect(root, [rel, '.pi/*.ts']);
    expect(got.paths).toEqual([rel]);
    expect(got.missing).toEqual([]);
  });
});

describe('readList', () => {
  it('(empty) copy と push を書かない → 空として返す', () => {
    const starter = '~/Desktop/main/_pj-starter-pi-v3';
    const root = fakeRoot();
    writeJson(root, 'scripts/harness-sync/setting.json', { starter });
    expect(readList(root)).toEqual({ starter, copy: [], push: [] });
  });

  it('(error) 一覧のパスが無い → パスを入れた誤りで投げる', () => {
    const root = fakeRoot();
    const missing = join(root, 'scripts', 'harness-sync', 'setting.json');
    expect(() => readList(root)).toThrow(missing);
  });

  it('(error) 一覧の starter が無い → 投げる', () => {
    const root = fakeRoot();
    const file = join(root, 'scripts', 'harness-sync', 'setting.json');
    writeJson(root, 'scripts/harness-sync/setting.json', { copy: [] });
    expect(() => readList(root)).toThrow(file);
  });

  it('(error) 一覧の copy が配列でない → 投げる', () => {
    const root = fakeRoot();
    const file = join(root, 'scripts', 'harness-sync', 'setting.json');
    writeJson(root, 'scripts/harness-sync/setting.json', {
      starter: '~/x',
      copy: 'x',
    });
    expect(() => readList(root)).toThrow(file);
  });
});

describe('resolveStarter', () => {
  it('(happy) ルートと同じ starter → self', () => {
    const root = tempDir();
    expect(resolveStarter(root, root, toHome(tempDir()))).toEqual({
      kind: 'self',
      path: resolve(root),
    });
  });

  it('(happy) ルートと違う starter → other', () => {
    const origin = tempDir();
    const local = tempDir();
    expect(resolveStarter(local, origin, toHome(tempDir()))).toEqual({
      kind: 'other',
      path: resolve(origin),
    });
  });

  it('(error) 存在しない starter → 1 行のエラー', () => {
    const local = tempDir();
    const missing = join(local, 'no-such-starter');
    let message = '';
    try {
      resolveStarter(local, missing, toHome(tempDir()));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain(missing);
    expect(message.trim().split('\n')).toHaveLength(1);
  });

  it('(happy) ~で home を指す starter → other', () => {
    const home = toHome(tempDir());
    const root = tempDir();
    expect(resolveStarter(root, '~', home)).toEqual({
      kind: 'other',
      path: resolve(home),
    });
  });

  it('(error) ~経由で存在しない starter → 1 行のエラー', () => {
    const home = toHome(tempDir());
    const root = tempDir();
    const missing = join(home, 'no-such-starter');
    let message = '';
    try {
      resolveStarter(root, '~/no-such-starter', home);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain(missing);
    expect(message.trim().split('\n')).toHaveLength(1);
  });
});

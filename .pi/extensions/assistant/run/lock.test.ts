import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../../test/temp-dir.ts';
import { aliveByKill, lockFile, lockHeld, readLock, removeLock, writeLock } from './lock.ts';

/** セッションのディレクトリを 1 つ作る */
function aSessionDir(): string {
  const dir = tempDir();
  mkdirSync(dir, { recursive: true });
  return dir;
}

describe('ロックの読み書き', () => {
  it('(happy) 書いたロックを読める', () => {
    const dir = aSessionDir();
    writeLock(dir, { pid: 123, session: 'session-1', at: 1 });
    expect(readLock(dir)).toEqual({ pid: 123, session: 'session-1', at: 1 });
  });

  it('(empty) ロックがない → undefined', () => {
    expect(readLock(aSessionDir())).toBe(undefined);
  });

  it('(error) ロックが壊れている → undefined', () => {
    const dir = aSessionDir();
    writeFileSync(lockFile(dir), '{');
    expect(readLock(dir)).toBe(undefined);
  });

  it('(error) 形が違う → undefined', () => {
    const dir = aSessionDir();
    writeFileSync(lockFile(dir), JSON.stringify({ pid: 0, session: 'x', at: 1 }));
    expect(readLock(dir)).toBe(undefined);
  });

  it('(happy) 消したロックは読めない', () => {
    const dir = aSessionDir();
    writeLock(dir, { pid: 123, session: 'session-1', at: 1 });
    removeLock(dir);
    expect(readLock(dir)).toBe(undefined);
  });
});

describe('使用中の判定', () => {
  it('(happy) ロックを持つプロセスが生きている → 使用中', () => {
    expect(lockHeld({ pid: 123, session: 'x', at: 1 }, () => true)).toBe(true);
  });

  it('(happy) ロックを持つプロセスが死んでいる → 使用中でない', () => {
    expect(lockHeld({ pid: 123, session: 'x', at: 1 }, () => false)).toBe(false);
  });

  it('(empty) ロックがない → 使用中でない', () => {
    expect(lockHeld(undefined, () => true)).toBe(false);
  });

  it('(happy) 自分の pid は生きている', () => {
    expect(aliveByKill(process.pid)).toBe(true);
  });

  it('(error) いない pid は生きていない', () => {
    expect(aliveByKill(4194303)).toBe(false);
  });

  it('(error) pid が正しくない → 生きていない', () => {
    expect(aliveByKill(0)).toBe(false);
  });
});

describe('ロックの場所', () => {
  it('(happy) セッションのディレクトリの直下', () => {
    expect(lockFile(join('/tmp', 'session-1'))).toBe(join('/tmp', 'session-1', 'lock.json'));
  });
});

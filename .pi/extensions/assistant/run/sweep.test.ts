import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../../tooling/test-support/temp-dir.fixture.ts';
import { writeLock } from './lock.ts';
import { ensurePlace, placeFor } from './place.ts';
import { sweepPlaces } from './sweep.ts';
import type { AssistantGit } from './worktree.ts';

/** 掃除に渡す一式。git は何も登録していないものとして返す */
function aSweep(root: string, keep: readonly string[], alive: (pid: number) => boolean) {
  const git: AssistantGit = {
    topLevel: () => ({ kind: 'found', path: '/repo' }),
    createWorktree: () => ({ kind: 'created' }),
    listWorktrees: () => ({ kind: 'listed', paths: [] }),
    removeWorktree: () => ({ kind: 'removed' }),
  };
  return {
    root,
    project: 'repo-1234abcd',
    repo: '/repo',
    git,
    alive,
    keep,
  };
}

/** セッションの場所を 1 つ作り、ロックを置く */
function aPlace(root: string, session: string, lock?: string): string {
  const place = placeFor(root, 'repo-1234abcd', session);
  ensurePlace(place);
  if (lock !== undefined) {
    writeFileSync(join(place.dir, 'lock.json'), lock);
  }
  return place.dir;
}

describe('開始時の掃除', () => {
  it('(error) ロックはあるが読めない場所 → 判断できないので残す', () => {
    const root = tempDir();
    const dir = aPlace(root, 'session-broken', '{');
    expect(sweepPlaces(aSweep(root, [], () => false))).toEqual([]);
    expect(existsSync(dir)).toBe(true);
  });

  it('(happy) ロックの持ち主が死んでいる場所 → 消す', () => {
    const root = tempDir();
    const dir = aPlace(root, 'session-dead');
    writeLock(dir, { pid: 222, session: 'session-dead', at: 1 });
    expect(sweepPlaces(aSweep(root, [], () => false))).toEqual(['session-dead']);
    expect(existsSync(dir)).toBe(false);
  });

  it('(happy) ロックの持ち主が生きている場所 → 残す', () => {
    const root = tempDir();
    const dir = aPlace(root, 'session-live');
    writeLock(dir, { pid: 111, session: 'session-live', at: 1 });
    expect(sweepPlaces(aSweep(root, [], (pid) => pid === 111))).toEqual([]);
    expect(existsSync(dir)).toBe(true);
  });

  it('(happy) ロックがない場所 → 使用中でないので消す', () => {
    const root = tempDir();
    const dir = aPlace(root, 'session-nolock');
    expect(sweepPlaces(aSweep(root, [], () => true))).toEqual(['session-nolock']);
    expect(existsSync(dir)).toBe(false);
  });

  it('(happy) keep に挙げた場所 → 使用中でなくても残す', () => {
    const root = tempDir();
    const dir = aPlace(root, 'session-current');
    mkdirSync(join(dir, 'conversations'), { recursive: true });
    expect(sweepPlaces(aSweep(root, ['session-current'], () => false))).toEqual([]);
    expect(existsSync(dir)).toBe(true);
  });
});

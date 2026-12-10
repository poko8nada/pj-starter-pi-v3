import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../../test/temp-dir.ts';
import {
  conversationFile,
  ensurePlace,
  highestNumber,
  nameOf,
  placeFor,
  projectKey,
  roleOf,
  rootFor,
  worktreePath,
} from './place.ts';

describe('保存先の名前', () => {
  it('(happy) ユーザー ID → そのユーザーのルート', () => {
    expect(rootFor(501).endsWith('/pi-assistant-501')).toBe(true);
  });

  it('(boundary) ユーザー ID がない → user のルート', () => {
    expect(rootFor(undefined).endsWith('/pi-assistant-user')).toBe(true);
  });

  it('(happy) 同じ名前でパスが違うリポジトリ → 違う名前', () => {
    expect(projectKey('/home/a/repo')).not.toBe(projectKey('/home/b/repo'));
  });

  it('(happy) 同じパス → 同じ名前（毎回変わらない）', () => {
    expect(projectKey('/home/a/repo')).toBe(projectKey('/home/a/repo'));
  });
});

describe('placeFor', () => {
  it('(happy) ルート・プロジェクト・セッションの下に worktrees と conversations を置く', () => {
    const place = placeFor('/root', 'repo-1234abcd', 'session-1');
    expect(place.dir).toBe('/root/repo-1234abcd/session-1');
    expect(place.worktrees).toBe('/root/repo-1234abcd/session-1/worktrees');
    expect(place.conversations).toBe('/root/repo-1234abcd/session-1/conversations');
  });
});

describe('ensurePlace', () => {
  it('(happy) 保存先を作り、そのユーザーだけが入れるようにする', () => {
    const root = tempDir();
    const place = placeFor(root, 'repo-1234abcd', 'session-1');
    ensurePlace(place);
    expect(statSync(place.dir).isDirectory()).toBe(true);
    expect(statSync(place.worktrees).isDirectory()).toBe(true);
    expect(statSync(place.conversations).isDirectory()).toBe(true);
    expect(statSync(place.dir).mode & 0o777).toBe(0o700);
  });
});

describe('子の名前', () => {
  it('(boundary) 1 桁の番号 → 2 桁に揃える', () => {
    expect(nameOf('review', 1)).toBe('review-01');
  });

  it('(boundary) 3 桁の番号 → そのまま', () => {
    expect(nameOf('review', 100)).toBe('review-100');
  });

  it('(happy) 名前からロールを読む', () => {
    expect(roleOf('trial-12')).toBe('trial');
  });

  it('(error) 番号がない名前 → undefined', () => {
    expect(roleOf('trial')).toBe(undefined);
  });
});

describe('highestNumber', () => {
  it('(happy) 残っている会話のうち、一番大きい番号', () => {
    const place = placeFor(tempDir(), 'repo-1234abcd', 'session-1');
    ensurePlace(place);
    writeFileSync(conversationFile(place, 'review-01'), '');
    writeFileSync(conversationFile(place, 'trial-03'), '');
    writeFileSync(join(place.conversations, 'notes.txt'), '');
    expect(highestNumber(place)).toBe(3);
  });

  it('(empty) 会話がない → 0', () => {
    const place = placeFor(tempDir(), 'repo-1234abcd', 'session-1');
    ensurePlace(place);
    expect(highestNumber(place)).toBe(0);
  });

  it('(empty) 保存先がない → 0', () => {
    const place = placeFor(tempDir(), 'repo-1234abcd', 'session-1');
    expect(highestNumber(place)).toBe(0);
  });

  it('(happy) 3 桁の番号も数える', () => {
    const place = placeFor(tempDir(), 'repo-1234abcd', 'session-1');
    ensurePlace(place);
    mkdirSync(place.conversations, { recursive: true });
    writeFileSync(conversationFile(place, 'review-100'), '');
    expect(highestNumber(place)).toBe(100);
  });
});

describe('子のファイルの場所', () => {
  it('(happy) 会話とワークツリーは別のディレクトリに置く', () => {
    const place = placeFor('/root', 'repo-1234abcd', 'session-1');
    expect(conversationFile(place, 'review-01')).toBe(`${place.conversations}/review-01.jsonl`);
    expect(worktreePath(place, 'review-01')).toBe(`${place.worktrees}/review-01`);
  });
});

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../../test/temp-dir.ts';
import { dayFile, dayName, placeFor, projectKey } from './place.ts';

// 保存場所のパス計算だけを試す。ファイルを読む範囲と掃除は入口（index.record.test.ts）が持つ。

describe('保存場所の名前', () => {
  it('(happy) 同じ名前でパスが違う repo → 違う名前になる', () => {
    const left = join(tempDir(), 'repo');
    const right = join(tempDir(), 'repo');
    expect(projectKey(left)).not.toBe(projectKey(right));
  });
});

describe('日付の名前', () => {
  it('(boundary) ローカル時刻の 0:30 → そのローカルの日', () => {
    // ローカル時刻で組んだ日付を返す（機械の時差に依らない）
    expect(dayName(new Date(2026, 9, 10, 0, 30))).toBe('2026-10-10');
  });
});

describe('その日のファイル', () => {
  it('(happy) 保存場所と日付 → その日のファイルを指す', () => {
    const place = placeFor(tempDir(), tempDir());
    expect(dayFile(place, new Date(2026, 9, 10))).toBe(join(place.dir, '2026-10-10.jsonl'));
  });
});

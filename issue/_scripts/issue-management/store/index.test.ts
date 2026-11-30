/**
 * `issue/_scripts/issue-management/store/index.ts` の振る舞いを試す。
 *
 * 一時の保存場所を作り、ファイルが実際に移る・消えるところまで見る。
 */

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../../test/temp-dir.ts';
import { issueRoot } from '../issue.fixture.ts';
import {
  canMove,
  create,
  directoryOf,
  list,
  locate,
  move,
  read,
  remove,
  stateOf,
  STATES,
  write,
  type State,
} from './index.ts';

/**
 * 1 つのフォルダにあるファイル名。
 */
function namesIn(root: string, state: State): readonly string[] {
  const directory = join(root, directoryOf(state));
  return existsSync(directory) ? readdirSync(directory).toSorted() : [];
}

describe('directoryOf / stateOf', () => {
  it('(happy) 状態 → それぞれのフォルダ名', () => {
    expect(directoryOf('not_yet')).toBe('01not_yet');
    expect(directoryOf('in_review')).toBe('20in_review');
    expect(directoryOf('archive')).toBe('99archive');
  });

  it('(happy) フォルダ名 → 元の状態', () => {
    for (const state of STATES) {
      expect(stateOf(directoryOf(state))).toBe(state);
    }
  });

  it('(error) 知らないフォルダ → null', () => {
    expect(stateOf('01notyet')).toBeNull();
  });
});

describe('canMove', () => {
  it('(happy) 隣同士 → 前にも後ろにも移れる', () => {
    expect(canMove('not_yet', 'wip')).toBe(true);
    expect(canMove('wip', 'not_yet')).toBe(true);
    expect(canMove('in_review', 'done')).toBe(true);
    expect(canMove('done', 'in_review')).toBe(true);
  });

  it('(error) 隣でない 2 つ → 移れない', () => {
    expect(canMove('not_yet', 'in_review')).toBe(false);
    expect(canMove('done', 'not_yet')).toBe(false);
  });

  it('(happy) pending と archive → どこからでも移れる', () => {
    expect(canMove('not_yet', 'pending')).toBe(true);
    expect(canMove('done', 'archive')).toBe(true);
    expect(canMove('pending', 'archive')).toBe(true);
    expect(canMove('archive', 'not_yet')).toBe(true);
  });

  it('(error) 同じ状態 → 移ることではない', () => {
    expect(canMove('wip', 'wip')).toBe(false);
  });
});

describe('list / locate', () => {
  it('(empty) 何もない保存場所 → 空', () => {
    expect(list(tempDir('issue-'))).toEqual([]);
  });

  it('(happy) 6 つのフォルダをまたいで集める → 3 件', () => {
    const root = issueRoot([
      ['not_yet', '261130_01'],
      ['wip', '261130_02'],
      ['archive', '261129_01'],
    ]);
    expect(list(root).toSorted()).toEqual(['261129_01.md', '261130_01.md', '261130_02.md']);
  });

  it('(happy) 名から場所が分かる → そのパス', () => {
    const root = issueRoot([['in_review', '261130_01']]);
    expect(locate(root, '261130_01')).toBe(join(root, '20in_review', '261130_01.md'));
  });

  it('(empty) ない名 → null', () => {
    expect(locate(tempDir('issue-'), '261130_01')).toBeNull();
  });

  it('(error) 同じ名が 2 か所 → エラー', () => {
    const root = issueRoot([
      ['not_yet', '261130_01'],
      ['wip', '261130_01'],
    ]);
    expect(() => locate(root, '261130_01')).toThrow(/more than one place/);
  });

  it('(error) issue の名でない → エラー', () => {
    expect(() => locate(tempDir('issue-'), '../secret')).toThrow(/not an issue name/);
  });
});

describe('create', () => {
  it('(happy) not_yet に中身つきで置く → 読み出せる', () => {
    const root = tempDir('issue-');
    create(root, '261130_01', '# 題名:mid');
    expect(read(root, '261130_01')).toBe('# 題名:mid');
    expect(namesIn(root, 'not_yet')).toEqual(['261130_01.md']);
  });

  it('(error) 同じ名が既にある → エラー', () => {
    const root = issueRoot([['wip', '261130_01']]);
    expect(() => {
      create(root, '261130_01', '');
    }).toThrow(/already exists/);
  });
});

describe('read / write', () => {
  it('(happy) 書いた物 → そのまま読める', () => {
    const root = issueRoot([['wip', '261130_01']]);
    write(root, '261130_01', '一行目\n二行目\n');
    expect(read(root, '261130_01')).toBe('一行目\n二行目\n');
  });

  it('(error) ない名 → エラー', () => {
    expect(() => read(tempDir('issue-'), '261130_01')).toThrow(/no such issue/);
  });
});

describe('move', () => {
  it('(happy) not_yet から wip へ → 中身を保って移る', () => {
    const root = issueRoot([['not_yet', '261130_01']]);
    write(root, '261130_01', '中身');
    move(root, '261130_01', 'wip');
    expect(namesIn(root, 'not_yet')).toEqual([]);
    expect(namesIn(root, 'wip')).toEqual(['261130_01.md']);
    expect(read(root, '261130_01')).toBe('中身');
  });

  it('(error) 隣でない先へ → 移らず、元に残る', () => {
    const root = issueRoot([['not_yet', '261130_01']]);
    expect(() => {
      move(root, '261130_01', 'in_review');
    }).toThrow(/cannot move/);
    expect(namesIn(root, 'not_yet')).toEqual(['261130_01.md']);
  });

  it('(error) ない名 → エラー', () => {
    expect(() => {
      move(tempDir('issue-'), '261130_01', 'wip');
    }).toThrow(/no such issue/);
  });
});

describe('remove', () => {
  it('(happy) どこにあっても → 消える', () => {
    const root = issueRoot([['done', '261130_01']]);
    remove(root, '261130_01');
    expect(list(root)).toEqual([]);
  });

  it('(error) ない名 → エラー', () => {
    expect(() => {
      remove(tempDir('issue-'), '261130_01');
    }).toThrow(/no such issue/);
  });
});

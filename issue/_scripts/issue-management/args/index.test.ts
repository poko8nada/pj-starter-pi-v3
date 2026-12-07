/**
 * `issue/_scripts/issue-management/args/index.ts` の振る舞いを試す。
 *
 * 命令ごとに要る値の数と、値の形を見る。
 */

import { describe, expect, it } from 'vitest';
import { parse } from './index.ts';

describe('parse', () => {
  it('(empty) 引数がない → help', () => {
    expect(parse([])).toEqual({ kind: 'help' });
  });

  it('(boundary) --help だけ → help', () => {
    expect(parse(['--help'])).toEqual({ kind: 'help' });
  });

  it('(happy) --add 題名 mid → add', () => {
    expect(parse(['--add', '題名', 'mid'])).toEqual({
      kind: 'add',
      title: '題名',
      priority: 'mid',
      issueKind: 'standard',
    });
  });

  it('(happy) 空白を含むタイトル → そのまま読む', () => {
    const command = parse(['--add', 'issue の 分割', 'low']);
    expect(command).toEqual({
      kind: 'add',
      title: 'issue の 分割',
      priority: 'low',
      issueKind: 'standard',
    });
  });

  it('(happy) --add に --upgrade を指定 → upgrade 用の作成命令', () => {
    expect(parse(['--add', '依存更新', 'mid', '--upgrade'])).toEqual({
      kind: 'add',
      title: '依存更新',
      priority: 'mid',
      issueKind: 'upgrade',
    });
  });

  it('(happy) --set wip → set', () => {
    expect(parse(['--set', 'wip', '261130_01'])).toEqual({
      kind: 'set',
      state: 'wip',
      name: '261130_01',
    });
  });

  it('(happy) --set archive → set', () => {
    const command = parse(['--set', 'archive', '261130_07']);
    expect(command).toEqual({ kind: 'set', state: 'archive', name: '261130_07' });
  });

  it('(happy) --remove → remove', () => {
    expect(parse(['--remove', '261130_01'])).toEqual({ kind: 'remove', name: '261130_01' });
  });

  it('(error) 知らない命令 → エラー', () => {
    expect(() => {
      parse(['--nope']);
    }).toThrow(/unknown argument/);
  });

  it('(error) --add の値が足りない → エラー', () => {
    expect(() => {
      parse(['--add', '題名']);
    }).toThrow(/takes 2 value/);
  });

  it('(error) --add の値が多い → エラー', () => {
    expect(() => {
      parse(['--add', '題名', 'mid', 'extra']);
    }).toThrow(/takes 2 value/);
  });

  it('(error) 知らない優先度 → エラー', () => {
    expect(() => {
      parse(['--add', '題名', 'urgent']);
    }).toThrow(/not a priority/);
  });

  it('(error) 空のタイトル → エラー', () => {
    expect(() => {
      parse(['--add', '   ', 'mid']);
    }).toThrow(/empty title/);
  });

  it('(error) 2 行のタイトル → エラー', () => {
    expect(() => {
      parse(['--add', '題名\n二行目', 'mid']);
    }).toThrow(/one line/);
  });

  it('(error) 知らない状態 → エラー', () => {
    expect(() => {
      parse(['--set', 'doing', '261130_01']);
    }).toThrow(/not a state/);
  });

  it('(error) issue の名でない → エラー', () => {
    expect(() => {
      parse(['--remove', '261130-01']);
    }).toThrow(/not an issue name/);
  });

  it('(error) --remove の値がない → エラー', () => {
    expect(() => {
      parse(['--remove']);
    }).toThrow(/takes 1 value/);
  });
});

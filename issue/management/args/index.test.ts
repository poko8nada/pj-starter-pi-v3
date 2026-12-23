/**
 * `issue/management/args/index.ts` の振る舞いを試す。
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

  it('(error) --help に余分な値がある → エラー', () => {
    expect(() => parse(['--help', 'extra'])).toThrow(/takes 0 value/);
  });

  it('(happy) 優先度 high → 作成命令', () => {
    expect(parse(['--add', 'CIM', '題名', 'high'])).toEqual({
      kind: 'add',
      code: 'CIM',
      drafts: [{ title: '題名', priority: 'high' }],
      issueKind: 'normal',
      allocation: 'new',
    });
  });

  it('(happy) 略号と 2 件分のタイトル・優先度 → 同じ改修の作成命令', () => {
    expect(parse(['--add', 'CIM', 'issue の 分割', 'mid', '規則を更新', 'low'])).toEqual({
      kind: 'add',
      code: 'CIM',
      drafts: [
        { title: 'issue の 分割', priority: 'mid' },
        { title: '規則を更新', priority: 'low' },
      ],
      issueKind: 'normal',
      allocation: 'new',
    });
  });

  it('(happy) --upgrade と --continue を指定 → 専用の本文で連番を続ける作成命令', () => {
    expect(parse(['--add', '--upgrade', '--continue', 'UDE', '依存更新', 'mid'])).toEqual({
      kind: 'add',
      code: 'UDE',
      drafts: [{ title: '依存更新', priority: 'mid' }],
      issueKind: 'upgrade',
      allocation: 'continue',
    });
  });

  it('(happy) --set wip → set', () => {
    expect(parse(['--set', 'wip', '261130_CIM_01'])).toEqual({
      kind: 'set',
      state: 'wip',
      name: '261130_CIM_01',
    });
  });

  it('(happy) --set archive → set', () => {
    const command = parse(['--set', 'archive', '261130_CIM_07']);
    expect(command).toEqual({ kind: 'set', state: 'archive', name: '261130_CIM_07' });
  });

  it('(happy) --remove → remove', () => {
    expect(parse(['--remove', '261130_CIM_01'])).toEqual({
      kind: 'remove',
      name: '261130_CIM_01',
    });
  });

  it('(happy) --list wip → list', () => {
    expect(parse(['--list', 'wip'])).toEqual({ kind: 'list', state: 'wip' });
  });

  it('(happy) --path にID → path', () => {
    expect(parse(['--path', '261130_CIM_01'])).toEqual({
      kind: 'path',
      name: '261130_CIM_01',
    });
  });

  it.each([
    ['--list', 'wip', 'extra'],
    ['--path', '261130_CIM_01', 'extra'],
  ])('(error) %s に余分な値がある → エラー', (...command) => {
    expect(() => parse([...command])).toThrow(/takes 1 value/);
  });

  it('(error) --list に知らない状態 → エラー', () => {
    expect(() => parse(['--list', 'doing'])).toThrow(/not a state/);
  });

  it.each([['--list'], ['--path']])('(error) %s の値がない → エラー', (...command) => {
    expect(() => parse([...command])).toThrow(/takes \d value/);
  });

  it('(error) 知らない命令 → エラー', () => {
    expect(() => {
      parse(['--nope']);
    }).toThrow(/unknown argument/);
  });

  it('(error) --add の後にオプションしかない → エラー', () => {
    expect(() => parse(['--add', '--upgrade'])).toThrow(/requires a VOO and one or more/);
  });

  it('(error) 略号だけを指定 → エラー', () => {
    expect(() => parse(['--add', 'CIM'])).toThrow(/requires a VOO and one or more/);
  });

  it('(error) 2 件目に優先度を指定しない → エラー', () => {
    expect(() => parse(['--add', 'CIM', '題名', 'mid', '別の題名'])).toThrow(
      /title and priority pairs/,
    );
  });

  it('(error) 略号が英大文字 3 文字でない → エラー', () => {
    expect(() => parse(['--add', 'CI', '題名', 'mid'])).toThrow(
      /VOO must be three uppercase letters/,
    );
  });

  it('(error) 知らない --add オプション → エラー', () => {
    expect(() => parse(['--add', '--nope', 'CIM', '題名', 'mid'])).toThrow(/unknown --add option/);
  });

  it('(error) 同じ --add オプションを繰り返す → エラー', () => {
    expect(() => parse(['--add', '--continue', '--continue', 'CIM', '題名', 'mid'])).toThrow(
      /duplicate --add option/,
    );
  });

  it('(error) 知らない優先度 → エラー', () => {
    expect(() => {
      parse(['--add', 'CIM', '題名', 'urgent']);
    }).toThrow(/not a priority/);
  });

  it('(error) 空のタイトル → エラー', () => {
    expect(() => {
      parse(['--add', 'CIM', '   ', 'mid']);
    }).toThrow(/empty title/);
  });

  it('(error) 2 行のタイトル → エラー', () => {
    expect(() => {
      parse(['--add', 'CIM', '題名\n二行目', 'mid']);
    }).toThrow(/one line/);
  });

  it('(error) 知らない状態 → エラー', () => {
    expect(() => {
      parse(['--set', 'doing', '261130_CIM_01']);
    }).toThrow(/not a state/);
  });

  it.each([['--set', 'wip'], ['--remove']])(
    '(error) %s に旧形式の ID を指定 → エラー',
    (...command) => {
      expect(() => parse([...command, '261130_01'])).toThrow(/not an issue name/);
    },
  );

  it.each([['--set', 'wip'], ['--remove']])(
    '(error) %s に複数の ID を指定 → エラー',
    (...command) => {
      expect(() => parse([...command, '261130_CIM_01', '261130_CIM_02'])).toThrow(/takes \d value/);
    },
  );

  it('(error) --remove の値がない → エラー', () => {
    expect(() => {
      parse(['--remove']);
    }).toThrow(/takes 1 value/);
  });
});

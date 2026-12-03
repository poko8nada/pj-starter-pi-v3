import { describe, expect, it } from 'vitest';
import {
  SCRUB_BROKEN_MARK,
  SCRUB_DEFAULTS_MARK,
  SCRUB_HIDE_LINE,
  SCRUB_LAST_NONE,
  SCRUB_OFF_LINE,
  SCRUB_ON_LINE,
  SCRUB_REMOVED_LABEL,
  SCRUB_SHOW_LINE,
  SCRUB_SHOW_OFF,
  SCRUB_SHOW_ON,
  SCRUB_USAGE_LINE,
} from '../scrub.fixture.ts';
import { defaultSettings, type SettingsRead } from '../settings/schema.ts';
import { emptyStatus, type Status } from '../state/cell.ts';
import { parseCommand, runCommand, type CommandPort } from './scrub.ts';

// CommandPort は記録する偽物で渡す。出力の文はファクトリの印と回数から組む。

function fakePort(
  overrides: {
    readonly settings?: SettingsRead;
    readonly status?: Status;
  } = {},
): {
  readonly port: CommandPort;
  readonly written: boolean[];
  readonly shown: boolean[];
} {
  const written: boolean[] = [];
  const shown: boolean[] = [];
  const settings: SettingsRead = overrides.settings ?? {
    kind: 'ok',
    settings: defaultSettings(),
  };
  const status: Status = overrides.status ?? emptyStatus();
  return {
    written,
    shown,
    port: {
      settings: () => settings,
      status: () => status,
      writeEnabled: (enabled) => {
        written.push(enabled);
      },
      writeShow: (show) => {
        shown.push(show);
      },
    },
  };
}

describe('コマンドの実行', () => {
  it('(happy) 前後に空白のある off → writeEnabled が false を 1 回受け、off の行を返す', () => {
    const { port, written, shown } = fakePort();
    expect(runCommand(port, parseCommand(' off '))).toEqual([SCRUB_OFF_LINE]);
    expect(written).toEqual([false]);
    expect(shown).toEqual([]);
  });

  it('(happy) 大文字の ON → writeEnabled が true を 1 回受け、on の行を返す', () => {
    const { port, written, shown } = fakePort();
    expect(runCommand(port, parseCommand('ON'))).toEqual([SCRUB_ON_LINE]);
    expect(written).toEqual([true]);
    expect(shown).toEqual([]);
  });

  it('(happy) 大文字の SHOW → writeShow が true を 1 回受け、writeEnabled を呼ばない', () => {
    const { port, written, shown } = fakePort();
    expect(runCommand(port, parseCommand('SHOW'))).toEqual([SCRUB_SHOW_LINE]);
    expect(shown).toEqual([true]);
    expect(written).toEqual([]);
  });

  it('(happy) hide → writeShow が false を 1 回受け、writeEnabled を呼ばない', () => {
    const { port, written, shown } = fakePort();
    expect(runCommand(port, parseCommand('hide'))).toEqual([SCRUB_HIDE_LINE]);
    expect(shown).toEqual([false]);
    expect(written).toEqual([]);
  });

  it('(error) 未知の語 foo → 使い方の 1 行が返り、どちらも呼ばれない', () => {
    const { port, written, shown } = fakePort();
    expect(runCommand(port, parseCommand('foo'))).toEqual([SCRUB_USAGE_LINE]);
    expect(written).toEqual([]);
    expect(shown).toEqual([]);
  });

  it('(empty) 引数なし → 設定と状態の 4 行が返る', () => {
    const { port } = fakePort();
    expect(runCommand(port, parseCommand(''))).toEqual([
      SCRUB_ON_LINE,
      SCRUB_SHOW_ON,
      `${SCRUB_REMOVED_LABEL} 0`,
      SCRUB_LAST_NONE,
    ]);
  });

  it('(happy) enabled が false の設定 → off と回数と時刻の行になる', () => {
    const removed = 3;
    const lastAt = 200;
    const { port, written, shown } = fakePort({
      settings: { kind: 'ok', settings: { ...defaultSettings(), enabled: false } },
      status: { ...emptyStatus(), removed, lastAt },
    });
    expect(runCommand(port, parseCommand(''))).toEqual([
      SCRUB_OFF_LINE,
      SCRUB_SHOW_ON,
      `${SCRUB_REMOVED_LABEL} ${removed}`,
      `last: ${lastAt}`,
    ]);
    expect(written).toEqual([]);
    expect(shown).toEqual([]);
  });

  it('(boundary) show が false の設定 → show: off の行になる', () => {
    const { port } = fakePort({
      settings: { kind: 'ok', settings: { ...defaultSettings(), show: false } },
      status: emptyStatus(),
    });
    expect(runCommand(port, parseCommand(''))).toContain(SCRUB_SHOW_OFF);
  });

  it('(error) 壊れた設定 → 壊れている旨と既定で動いている旨の行になる', () => {
    const { port, written, shown } = fakePort({
      settings: { kind: 'broken', reason: 'not JSON' },
      status: emptyStatus(),
    });
    const lines = runCommand(port, parseCommand(''));
    const text = lines.join('\n');
    expect(text).toContain(SCRUB_BROKEN_MARK);
    expect(text).toContain(SCRUB_DEFAULTS_MARK);
    expect(lines).toContain(SCRUB_ON_LINE);
    expect(lines).toContain(SCRUB_SHOW_ON);
    expect(written).toEqual([]);
    expect(shown).toEqual([]);
  });
});

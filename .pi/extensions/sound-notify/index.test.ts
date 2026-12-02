/**
 * 入力待ち・ターン完了・コミット・圧縮の音と、通知の配線を、記録する鳴らす関数で確かめる。
 *
 * afplay は起動しない。`setPlayer` に記録するだけの関数を渡し、テストの終わりに元へ戻す。
 * イベントの判定は `handleToolExecutionEnd` と `handleSessionCompact` に直接渡し、
 * pi と ctx は必要な窓口だけの偽物で足りる。入口の配線は `registerSoundHandlers` に
 * 設定を直接渡し、実 FS の `settings.json` に依存させない。既定 export の結線と
 * `settings.json` の読み込みだけは、一時ディレクトリの実ファイルで確かめる。
 *
 * 偽の `pi` は `index.fixture.ts` の `recordingPi()` が組み立てる。
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolExecutionEndEvent } from '@earendil-works/pi-coding-agent';
import { describe, expect, it, onTestFinished } from 'vitest';
import { settingsDirWith } from '../../../test/settings.fixture.ts';
import { tempDir } from '../../../test/temp-dir.ts';
import entry, {
  handleSessionCompact,
  handleToolExecutionEnd,
  registerSoundHandlers,
  setPlayer,
  type CtxPort,
  type PiPort,
} from './index.ts';
import { recordingPi, type RecordingPi } from './index.fixture.ts';
import { aSettings, aSettingsText } from './settings.fixture.ts';
import { readSettings } from './settings/read.ts';
import { defaultSettings, type Settings } from './settings/schema.ts';

const CMUX_COMMAND = 'cmux';
const CMUX_NOTIFY = 'notify';
const CMUX_FLAG_TITLE = '--title';
const CMUX_FLAG_SUBTITLE = '--subtitle';
const CMUX_FLAG_BODY = '--body';
const NOTIFICATION_TITLE = 'pi';

const CUSTOM_SOUND = 'Basso';
const REWRITTEN_SOUND = 'Funk';
const PERMISSION_TITLE = 'Permission Required';
const QUESTION_TITLE = 'Which one?';

const pi: PiPort = { exec: async () => undefined };
const ctx: CtxPort = { hasUI: true };
const noUI: CtxPort = { hasUI: false };
const defaults: Settings = aSettings();

function commitEvent(overrides: Partial<ToolExecutionEndEvent> = {}): ToolExecutionEndEvent {
  return {
    type: 'tool_execution_end',
    toolCallId: 't1',
    toolName: 'bash',
    result: {
      content: [{ type: 'text', text: '[main abc1234] Add feature\n 1 file changed' }],
    },
    isError: false,
    ...overrides,
  };
}

function run(event: ToolExecutionEndEvent, config: Settings = defaults): void {
  handleToolExecutionEnd(pi, ctx, event, config);
}

function createEntry(config: Settings = defaults): RecordingPi {
  const recording = recordingPi();
  registerSoundHandlers(recording.pi, config);
  return recording;
}

/** 既定 export を一時ディレクトリの実ファイルで走らせる。dir も返す。 */
function entryWithFile(text: string): RecordingPi & { readonly dir: string } {
  const dir = settingsDirWith(text);
  const recording = recordingPi();
  entry(recording.pi, dir);
  return { ...recording, dir };
}

/** 鳴った音を記録し、テストの終わりに元の処理へ戻す。 */
function records(): readonly string[] {
  const played: string[] = [];
  const restore = setPlayer(async (_pi, soundName) => {
    played.push(soundName);
  });
  onTestFinished(restore);
  return played;
}

describe('設定', () => {
  it('(happy) enabled が false → 音も通知もしない', async () => {
    const played = records();
    const disabled = aSettings({ enabled: false });
    const { handlers, calls } = createEntry(disabled);

    await handlers.get('agent_settled')?.({}, ctx);
    handleToolExecutionEnd(pi, ctx, commitEvent(), disabled);

    expect(played).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('(happy) notifications が false → 音は鳴るが cmux を呼ばない', async () => {
    const played = records();
    const quiet = aSettings({ notifications: false });
    const { handlers, calls } = createEntry(quiet);

    await handlers.get('agent_settled')?.({}, ctx);

    expect(played).toEqual([quiet.sounds.done]);
    expect(calls).toEqual([]);
  });
});

describe('既定の export', () => {
  it('(happy) 登録後に設定を書き換えても → 起動時に読んだ音のまま', async () => {
    const played = records();
    const { dir, handlers } = entryWithFile(aSettingsText({ sounds: { commit: CUSTOM_SOUND } }));

    writeFileSync(
      join(dir, 'settings.json'),
      aSettingsText({ sounds: { commit: REWRITTEN_SOUND } }),
    );
    await handlers.get('tool_execution_end')?.(commitEvent(), ctx);

    expect(played).toEqual([CUSTOM_SOUND]);
  });
});

describe('commit の音', () => {
  it('(happy) bash の結果にコミットの形がある → commit の音が 1 回鳴る', () => {
    const played = records();

    run(commitEvent());

    expect(played).toEqual([defaults.sounds.commit]);
  });

  it('(boundary) bash の結果にコミットの形がない → 鳴らない', () => {
    const played = records();

    run(commitEvent({ result: { content: [{ type: 'text', text: 'ok\n3 passed' }] } }));

    expect(played).toEqual([]);
  });

  it('(boundary) toolName が bash 以外 → 鳴らない', () => {
    const played = records();

    run(commitEvent({ toolName: 'read' }));

    expect(played).toEqual([]);
  });

  it('(error) isError が真 → 鳴らない', () => {
    const played = records();

    run(commitEvent({ isError: true }));

    expect(played).toEqual([]);
  });

  it('(happy) sounds.commit を別名にした → その名前で鳴る', () => {
    const played = records();

    run(commitEvent(), aSettings({ sounds: { commit: CUSTOM_SOUND } }));

    expect(played).toEqual([CUSTOM_SOUND]);
  });
});

describe('compact の音', () => {
  it('(happy) 圧縮が終わる → compact の音が鳴り、cmux を呼ばない', () => {
    const played = records();
    const { pi: recording, calls } = recordingPi();

    handleSessionCompact(recording, ctx, defaults);

    expect(played).toEqual([defaults.sounds.compact]);
    expect(calls).toEqual([]);
  });

  it('(happy) sounds.compact を別名にした → その名前で鳴る', () => {
    const played = records();

    handleSessionCompact(pi, ctx, aSettings({ sounds: { compact: CUSTOM_SOUND } }));

    expect(played).toEqual([CUSTOM_SOUND]);
  });
});

describe('入力待ち', () => {
  it('(happy) hasUI が false → 鳴らない', () => {
    const played = records();

    handleToolExecutionEnd(pi, noUI, commitEvent(), defaults);
    handleSessionCompact(pi, noUI, defaults);

    expect(played).toEqual([]);
  });

  it('(happy) title が permission を含む → permission の音', async () => {
    const played = records();
    const { handlers } = createEntry();

    await handlers.get('ui_prompt_start')?.({ title: PERMISSION_TITLE }, ctx);

    expect(played).toEqual([defaults.sounds.permission]);
  });

  it('(happy) 普通の質問 → question の音', async () => {
    const played = records();
    const { handlers } = createEntry();

    await handlers.get('ui_prompt_start')?.({ title: QUESTION_TITLE }, ctx);

    expect(played).toEqual([defaults.sounds.question]);
  });

  it('(happy) ターン完了 → done の音と cmux の通知', async () => {
    const played = records();
    const { handlers, calls } = createEntry();

    await handlers.get('agent_settled')?.({}, ctx);

    expect(played).toEqual([defaults.sounds.done]);
    expect(calls).toEqual([
      {
        command: CMUX_COMMAND,
        args: [
          CMUX_NOTIFY,
          CMUX_FLAG_TITLE,
          NOTIFICATION_TITLE,
          CMUX_FLAG_SUBTITLE,
          'Done',
          CMUX_FLAG_BODY,
          'Turn complete',
        ],
      },
    ]);
  });
});

describe('session_compact の登録', () => {
  it('(happy) 登録されたハンドラを呼ぶ → compact の音が 1 回鳴る', async () => {
    const played = records();
    const { handlers } = createEntry();

    await handlers.get('session_compact')?.({}, ctx);

    expect(played).toEqual([defaults.sounds.compact]);
  });
});

describe('settings.json の読み込み', () => {
  it('(happy) 正常な設定ファイル → その設定を返す', () => {
    const overrides = { enabled: false, sounds: { commit: CUSTOM_SOUND } };

    expect(readSettings(settingsDirWith(aSettingsText(overrides)))).toEqual({
      kind: 'ok',
      settings: aSettings(overrides),
    });
  });

  it('(empty) 設定ファイルがない → 既定値を返す', () => {
    expect(readSettings(tempDir())).toEqual({ kind: 'ok', settings: defaultSettings() });
  });

  it('(error) 壊れた JSON → broken を返す', () => {
    expect(readSettings(settingsDirWith('{"enabled":')).kind).toBe('broken');
  });
});

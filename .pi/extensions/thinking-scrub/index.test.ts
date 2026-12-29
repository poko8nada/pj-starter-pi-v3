import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type {
  AgentSettledEvent,
  BeforeAgentStartEvent,
  MessageEndEvent,
  MessageUpdateEvent,
  NormalizedBuildSystemPromptOptions,
} from '@earendil-works/pi-coding-agent';
import { settingsDirWith } from '../../test-support/settings.fixture.ts';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import {
  SCRUB_OFF_LINE,
  SCRUB_ON_LINE,
  SCRUB_REMOVED_LABEL,
  SCRUB_REMOVED_MARK,
  SCRUB_SHOW_LINE,
  SCRUB_SHOW_OFF,
  SCRUB_SHOW_ON,
  SCRUB_USAGE_LINE,
  DEGENERATE_REPEATS,
  DEGENERATE_UNIT,
  assistantMessage,
  assistantThinking,
  cycleText,
  degenerate,
  degenerateExpected,
  fillToLength,
  plainSentence,
  thinkingWithRun,
  unitSentence,
} from './scrub.fixture.ts';
import { createScrubWiring, type CommandCtx, type ScrubWiring } from './index.ts';
import { FOLLOWUP_TEXT } from './live/guard.ts';
import { readSettings } from './settings/read.ts';
import { configDirOf, defaultSettings, type SettingsRead } from './settings/schema.ts';

const charOnly = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);

/** 一時設定ディレクトリと固定時計で配線を作る。 */
function scrubWiring(
  options: {
    readonly settingsDir?: string;
    readonly readSettings?: () => SettingsRead;
    readonly followUp?: (content: string) => void;
    readonly now?: () => number;
  } = {},
): ScrubWiring {
  const dir = options.settingsDir ?? tempDir();
  return createScrubWiring({
    settingsDir: dir,
    now: options.now ?? (() => 7),
    followUp: options.followUp ?? (() => undefined),
    readSettings: options.readSettings ?? (() => readSettings(dir)),
  });
}

/** 周期のない長さ `length` の thinking を作る。 */
function plainThinking(length: number): string {
  return fillToLength(plainSentence, length);
}

interface Cmd {
  readonly notified: string[];
  readonly levels: (string | undefined)[];
  readonly ctx: CommandCtx;
}

/** コマンド実行の通知を記録する文脈を作る。 */
function commandCtx(): Cmd {
  const notified: string[] = [];
  const levels: (string | undefined)[] = [];
  return {
    notified,
    levels,
    ctx: {
      ui: {
        notify: (message: string, level?: string) => {
          notified.push(message);
          levels.push(level);
        },
      },
    },
  };
}

/** 中断の呼び出し回数を数える文脈を作る。 */
function abortCtx(): {
  readonly count: () => number;
  readonly ctx: { readonly abort: () => void };
} {
  let aborts = 0;
  return {
    count: () => aborts,
    ctx: {
      abort: () => {
        aborts += 1;
      },
    },
  };
}

function messageEnd(message: MessageEndEvent['message']): MessageEndEvent {
  return { type: 'message_end', message };
}

function messageUpdate(message: MessageEndEvent['message']): MessageUpdateEvent {
  if (message.role !== 'assistant') {
    throw new Error('message_update は assistant のメッセージだけを受ける');
  }
  return {
    type: 'message_update',
    message,
    assistantMessageEvent: { type: 'thinking_delta', contentIndex: 0, delta: '', partial: message },
  };
}

function agentSettled(aborted: boolean): AgentSettledEvent {
  return { type: 'agent_settled', aborted };
}

function promptOptions(): NormalizedBuildSystemPromptOptions {
  return {
    cwd: '/repo',
    selectedTools: [],
    hiddenTools: [],
    toolSnippets: {},
    toolGuidelines: {},
    promptGuidelines: [],
    appendSystemPrompt: '',
    sections: {},
    contextFiles: [],
    skills: [],
  };
}

function beforeUser(): BeforeAgentStartEvent {
  return {
    type: 'before_agent_start',
    messageType: 'user',
    prompt: '依頼',
    systemPrompt: '',
    systemPromptOptions: promptOptions(),
  };
}

function beforeCustom(): BeforeAgentStartEvent {
  return {
    type: 'before_agent_start',
    messageType: 'custom',
    message: {
      role: 'custom',
      customType: 'thinking-scrub',
      content: FOLLOWUP_TEXT,
      display: true,
      timestamp: 1,
    },
    systemPrompt: '',
    systemPromptOptions: promptOptions(),
  };
}

describe('メッセージ終了時の除去', () => {
  it('再送対象の thinking に文周期と文字周期がある → 対象だけをまとめ通常の回答と対象外を残す', () => {
    const pattern = [unitSentence(0), unitSentence(1), unitSentence(2)];
    const sentenceText = `前置き。 ${cycleText(pattern, 3)} 後書き。`;
    const sentenceExpected = `前置き。 ${pattern.join(' ')} 後書き。`;
    const charText = degenerate();
    const charExpected = degenerateExpected();
    const multiText = `foo${charOnly}bar middle foo${charOnly}bar`;
    const multiExpected = 'foo bar middle foo bar';
    const jsonSignature = '{"type":"reasoning"}';
    const sentenceBlock = {
      type: 'thinking' as const,
      thinking: sentenceText,
      thinkingSignature: 'reasoning_content',
    };
    const charBlock = {
      type: 'thinking' as const,
      thinking: charText,
      thinkingSignature: 'reasoning',
    };
    const multiBlock = {
      type: 'thinking' as const,
      thinking: multiText,
      thinkingSignature: 'reasoning_text',
    };
    const unsignedBlock = { type: 'thinking' as const, thinking: charText };
    const jsonBlock = {
      type: 'thinking' as const,
      thinking: charText,
      thinkingSignature: jsonSignature,
    };
    const redactedBlock = {
      type: 'thinking' as const,
      thinking: charText,
      thinkingSignature: 'reasoning_content',
      redacted: true,
    };
    const emptyBlock = {
      type: 'thinking' as const,
      thinking: charOnly,
      thinkingSignature: 'reasoning',
    };
    const answerBlock = { type: 'text' as const, text: '通常の回答' };
    const message = assistantMessage({
      content: [
        sentenceBlock,
        charBlock,
        multiBlock,
        unsignedBlock,
        jsonBlock,
        redactedBlock,
        emptyBlock,
        answerBlock,
      ],
    });
    const expectedContent = [
      { ...sentenceBlock, thinking: sentenceExpected },
      { ...charBlock, thinking: charExpected },
      { ...multiBlock, thinking: multiExpected },
      unsignedBlock,
      jsonBlock,
      redactedBlock,
      emptyBlock,
      answerBlock,
    ];
    const expectedChars =
      sentenceText.length -
      sentenceExpected.length +
      (charText.length - charExpected.length) +
      (multiText.length - multiExpected.length);
    const wiring = scrubWiring({ now: () => 42 });
    const result = wiring.onMessageEnd(messageEnd(message));
    expect(result?.message).toEqual({ ...message, content: expectedContent });
    expect(wiring.getStatus()).toEqual({ removed: 4, lastAt: 42, failures: 0 });
    const userMessage = {
      role: 'user' as const,
      content: [{ type: 'text' as const, text: 'そのまま' }],
      timestamp: 1,
    };
    expect(wiring.onMessageEnd(messageEnd(userMessage))).toBeUndefined();
    expect(wiring.getStatus()).toEqual({ removed: 4, lastAt: 42, failures: 0 });
    const end = commandCtx();
    wiring.onAgentEnd(end.ctx);
    expect(end.notified).toEqual([`${SCRUB_REMOVED_MARK} 4 (${expectedChars} chars)`]);
    expect(end.levels).toEqual(['info']);
  });
});

describe('生成中の停止とフォローアップ', () => {
  it('署名なし thinking に文周期が現れる → 境界では止めず到達時に中断し確定後だけ再開する', () => {
    const live = defaultSettings().live;
    const followUps: string[] = [];
    const dir = tempDir();
    let reads = 0;
    const wiring = scrubWiring({
      settingsDir: dir,
      followUp: (content) => followUps.push(content),
      readSettings: () => {
        reads += 1;
        return readSettings(dir);
      },
    });
    const abort = abortCtx();
    const plain = plainThinking(live.minThinking);
    const cycle = cycleText([unitSentence(0), unitSentence(1), unitSentence(2)], 3);
    const filler = live.scanEvery - 1 - cycle.length;
    const exactAdded = `${'x'.repeat(filler)}\n${cycle}`;
    const belowAdded = `${'x'.repeat(filler - 1)}\n${cycle}`;

    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(thinkingWithRun(live.minThinking - 1))),
      abort.ctx,
    );
    expect(abort.count()).toBe(0);
    wiring.onMessageUpdate(messageUpdate(assistantThinking(plain)), abort.ctx);
    expect(abort.count()).toBe(0);
    const readsAtPlain = reads;
    wiring.onMessageUpdate(messageUpdate(assistantThinking(plain + belowAdded)), abort.ctx);
    expect(abort.count()).toBe(0);
    expect(reads).toBe(readsAtPlain);
    wiring.onMessageUpdate(messageUpdate(assistantThinking(plain + exactAdded)), abort.ctx);
    expect(abort.count()).toBe(1);
    expect(reads).toBe(readsAtPlain + 1);

    wiring.onAgentSettled(agentSettled(false));
    expect(followUps).toEqual([]);
    wiring.onAgentSettled(agentSettled(true));
    expect(followUps).toEqual([FOLLOWUP_TEXT]);
    wiring.onAgentSettled(agentSettled(true));
    expect(followUps).toEqual([FOLLOWUP_TEXT]);

    wiring.onBeforeAgentStart(beforeCustom());
    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(plain + exactAdded + exactAdded)),
      abort.ctx,
    );
    expect(abort.count()).toBe(2);
    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(plain + exactAdded + exactAdded + exactAdded)),
      abort.ctx,
    );
    expect(abort.count()).toBe(2);

    wiring.onBeforeAgentStart(beforeUser());
    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(thinkingWithRun(live.minThinking))),
      abort.ctx,
    );
    expect(abort.count()).toBe(3);
  });
});

describe('止めない生成と終了時の除去', () => {
  const live = defaultSettings().live;
  it.each([
    {
      name: '通常文だけが続く',
      thinking: plainThinking(live.minThinking + live.scanEvery),
    },
    {
      name: '文字周期だけが末尾にある',
      thinking: `${plainThinking(live.minThinking + live.scanEvery - charOnly.length)}${charOnly}`,
    },
  ])('$name → 生成を止めず利用者の中断でも再開しない', ({ thinking }) => {
    const followUps: string[] = [];
    const wiring = scrubWiring({ followUp: (content) => followUps.push(content) });
    const abort = abortCtx();
    wiring.onMessageUpdate(messageUpdate(assistantThinking(thinking)), abort.ctx);
    expect(abort.count()).toBe(0);
    wiring.onAgentSettled(agentSettled(true));
    expect(followUps).toEqual([]);
  });

  it('生成中に止めない文字周期が終了時に届く → まとめて除去する', () => {
    const wiring = scrubWiring();
    const result = wiring.onMessageEnd(messageEnd(assistantMessage()));
    expect(result?.message).toEqual(
      assistantMessage({
        content: [
          {
            type: 'thinking',
            thinking: degenerateExpected(),
            thinkingSignature: 'reasoning_content',
          },
        ],
      }),
    );
    expect(wiring.getStatus().removed).toBe(1);
  });
});

describe('設定の再読み込み', () => {
  it('別の作業ディレクトリから拡張側の設定を直接編集する → 次の走査と終了時に新条件が反映される', () => {
    const extensionRoot = tempDir();
    const extensionModule = join(extensionRoot, '.pi', 'extensions', 'thinking-scrub');
    const configDir = configDirOf(extensionModule);
    mkdirSync(configDir, { recursive: true });
    const configFile = join(configDir, 'thinking-scrub.json');
    const first = {
      enabled: true,
      show: true,
      live: { minThinking: 1000, scanEvery: 100, tail: 1000, maxAborts: 2 },
      sentence: { minCycles: 3, minRunChars: 20, maxPeriodUnits: 64 },
    };
    writeFileSync(configFile, JSON.stringify(first));
    const firstText = readFileSync(configFile, 'utf8');
    const workRoot = tempDir();
    const workConfigDir = join(workRoot, '.pi', 'config');
    mkdirSync(workConfigDir, { recursive: true });
    const workFile = join(workConfigDir, 'thinking-scrub.json');
    writeFileSync(workFile, JSON.stringify({ enabled: false }));
    const workBefore = readFileSync(workFile, 'utf8');
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(workRoot);
    try {
      let reads = 0;
      const wiring = scrubWiring({
        settingsDir: configDir,
        readSettings: () => {
          reads += 1;
          return readSettings(configDir);
        },
      });
      expect(readFileSync(configFile, 'utf8')).toBe(firstText);
      const abort = abortCtx();
      const base = plainThinking(1000);
      wiring.onMessageUpdate(messageUpdate(assistantThinking(base)), abort.ctx);
      expect(abort.count()).toBe(0);
      expect(readFileSync(configFile, 'utf8')).toBe(firstText);

      const second = { ...first, live: { ...first.live, scanEvery: 50 } };
      writeFileSync(configFile, JSON.stringify(second));
      const cycle = cycleText(['a.', 'b.', 'c.'], 3);
      const added = `${'x'.repeat(50 - 1 - cycle.length)}\n${cycle}`;
      const readsBeforeBelow = reads;
      wiring.onMessageUpdate(messageUpdate(assistantThinking(base + added)), abort.ctx);
      expect(abort.count()).toBe(0);
      expect(reads).toBe(readsBeforeBelow);
      wiring.onMessageUpdate(messageUpdate(assistantThinking(base + added + added)), abort.ctx);
      expect(abort.count()).toBe(1);
      expect(reads).toBe(readsBeforeBelow + 1);

      writeFileSync(configFile, JSON.stringify({ ...second, enabled: false }));
      expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeUndefined();
      expect(readFileSync(workFile, 'utf8')).toBe(workBefore);
    } finally {
      cwd.mockRestore();
    }
  });

  it.each([
    { name: '設定ファイルがない', setup: () => tempDir() },
    {
      name: '設定ファイルが読めない',
      setup: () => {
        const dir = tempDir();
        mkdirSync(join(dir, 'thinking-scrub.json'));
        return dir;
      },
    },
    {
      name: '設定ファイルの JSON が壊れている',
      setup: () => settingsDirWith('{', 'thinking-scrub.json'),
    },
  ])('$name → 同梱の調整値ではなく既定値で動く', ({ setup }) => {
    const wiring = scrubWiring({ settingsDir: setup() });
    const abort = abortCtx();
    wiring.onMessageUpdate(messageUpdate(assistantThinking(thinkingWithRun(8000))), abort.ctx);
    expect(abort.count()).toBe(0);
    const result = wiring.onMessageEnd(messageEnd(assistantMessage()));
    expect(result?.message).toEqual(
      assistantMessage({
        content: [
          {
            type: 'thinking',
            thinking: degenerateExpected(),
            thinkingSignature: 'reasoning_content',
          },
        ],
      }),
    );
  });
});

describe('cleanup の切替', () => {
  it('無効 → 有効の順に切り替える → 停止と除去が止まり再開後は元の設定と調整値で動く', () => {
    const custom = {
      ...defaultSettings(),
      show: false,
      live: {
        ...defaultSettings().live,
        minThinking: 1000,
        scanEvery: 100,
        tail: 1000,
        maxAborts: 2,
      },
      sentence: { ...defaultSettings().sentence, minRunChars: 20 },
    };
    const dir = settingsDirWith(custom, 'thinking-scrub.json');
    const file = join(dir, 'thinking-scrub.json');
    const wiring = scrubWiring({ settingsDir: dir });
    const ctx = commandCtx();
    wiring.onCommand('off', ctx.ctx);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ ...custom, enabled: false });
    expect(ctx.notified.at(-1)).toBe(SCRUB_OFF_LINE);

    const abort = abortCtx();
    wiring.onMessageUpdate(messageUpdate(assistantThinking(thinkingWithRun(1100))), abort.ctx);
    expect(abort.count()).toBe(0);
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeUndefined();

    wiring.onCommand('on', ctx.ctx);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ ...custom, enabled: true });
    expect(ctx.notified.at(-1)).toBe(SCRUB_ON_LINE);
    wiring.onMessageUpdate(messageUpdate(assistantThinking(thinkingWithRun(1200))), abort.ctx);
    expect(abort.count()).toBe(1);
    const result = wiring.onMessageEnd(messageEnd(assistantMessage()));
    expect(result?.message).toBeDefined();
    const end = commandCtx();
    wiring.onAgentEnd(end.ctx);
    expect(end.notified).toEqual([]);
    const reloaded = scrubWiring({ settingsDir: dir });
    expect(reloaded.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
  });

  it('構文不正の JSON に on を指定する → 既定の調整値と enabled true で設定を作り直す', () => {
    const dir = settingsDirWith('{', 'thinking-scrub.json');
    const wiring = scrubWiring({ settingsDir: dir });
    const ctx = commandCtx();
    wiring.onCommand('on', ctx.ctx);
    expect(JSON.parse(readFileSync(join(dir, 'thinking-scrub.json'), 'utf8'))).toEqual(
      defaultSettings(),
    );
    expect(ctx.notified.at(-1)).toBe(SCRUB_ON_LINE);
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
  });

  it('設定の書き込みに失敗する状態で切り替える → 成功を通知せず警告して旧設定を保つ', () => {
    const dir = settingsDirWith(defaultSettings(), 'thinking-scrub.json');
    const file = join(dir, 'thinking-scrub.json');
    const before = readFileSync(file, 'utf8');
    chmodSync(file, 0o444);
    try {
      const wiring = scrubWiring({ settingsDir: dir });
      const ctx = commandCtx();
      wiring.onCommand('hide', ctx.ctx);
      expect(ctx.notified).toHaveLength(1);
      expect(ctx.levels).toEqual(['warning']);
      expect(ctx.notified[0]).toContain('could not write');
      expect(ctx.notified[0]).not.toContain(SCRUB_SHOW_LINE);
      expect(readFileSync(file, 'utf8')).toBe(before);
    } finally {
      chmodSync(file, 0o644);
    }
  });
});

describe('cleanup の報告と状態', () => {
  it('複数回除去した実行を終える → 実行ごとに 1 回だけ報告し次の実行へ持ち越さない', () => {
    let now = 100;
    const dir = tempDir();
    const file = join(dir, 'thinking-scrub.json');
    const wiring = scrubWiring({ settingsDir: dir, now: () => now });
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    now = 110;
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    const first = commandCtx();
    wiring.onAgentEnd(first.ctx);
    const chars = degenerate().length - degenerateExpected().length;
    expect(first.notified).toEqual([`${SCRUB_REMOVED_MARK} 2 (${chars * 2} chars)`]);
    expect(first.levels).toEqual(['info']);

    const empty = commandCtx();
    wiring.onAgentEnd(empty.ctx);
    expect(empty.notified).toEqual([]);
    now = 200;
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    const second = commandCtx();
    wiring.onAgentEnd(second.ctx);
    expect(second.notified).toEqual([`${SCRUB_REMOVED_MARK} 1 (${chars} chars)`]);

    const status = commandCtx();
    wiring.onCommand('', status.ctx);
    expect(status.notified).toEqual([
      [SCRUB_ON_LINE, SCRUB_SHOW_ON, `${SCRUB_REMOVED_LABEL} 3`, 'last: 200'].join('\n'),
    ]);
    const invalid = commandCtx();
    wiring.onCommand('unknown', invalid.ctx);
    expect(invalid.notified).toEqual([SCRUB_USAGE_LINE]);
    expect(existsSync(file)).toBe(false);
  });

  it('報告を非表示にして除去し再表示する → 除去は続き過去分を混ぜず調整値と有効状態を保つ', () => {
    const custom = {
      ...defaultSettings(),
      show: false,
      live: {
        ...defaultSettings().live,
        minThinking: 1000,
        scanEvery: 100,
        tail: 1000,
        maxAborts: 2,
      },
    };
    const dir = settingsDirWith(custom, 'thinking-scrub.json');
    const file = join(dir, 'thinking-scrub.json');
    const wiring = scrubWiring({ settingsDir: dir });
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    const hiddenEnd = commandCtx();
    wiring.onAgentEnd(hiddenEnd.ctx);
    expect(hiddenEnd.notified).toEqual([]);
    const hiddenStatus = commandCtx();
    wiring.onCommand('', hiddenStatus.ctx);
    expect(hiddenStatus.notified).toEqual([
      [SCRUB_ON_LINE, SCRUB_SHOW_OFF, `${SCRUB_REMOVED_LABEL} 1`, 'last: 7'].join('\n'),
    ]);

    const show = commandCtx();
    wiring.onCommand('show', show.ctx);
    expect(show.notified.at(-1)).toBe(SCRUB_SHOW_LINE);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ ...custom, show: true });
    const afterShow = commandCtx();
    wiring.onAgentEnd(afterShow.ctx);
    expect(afterShow.notified).toEqual([]);
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    const report = commandCtx();
    wiring.onAgentEnd(report.ctx);
    const chars = degenerate().length - degenerateExpected().length;
    expect(report.notified).toEqual([`${SCRUB_REMOVED_MARK} 1 (${chars} chars)`]);
  });
});

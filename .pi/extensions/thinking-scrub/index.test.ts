import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type {
  AgentSettledEvent,
  BeforeAgentStartEvent,
  MessageEndEvent,
  MessageUpdateEvent,
  NormalizedBuildSystemPromptOptions,
} from '@earendil-works/pi-coding-agent';
import {
  DEGENERATE_PREFIX,
  DEGENERATE_SUFFIX,
  DEGENERATE_UNIT,
  NORMAL_THINKING,
  SCRUB_REMOVED_MARK,
  assistantMessage,
  assistantThinking,
  degenerate,
  degenerateExpected,
  thinkingWithRun,
} from './scrub.fixture.ts';
import { settingsDirWith } from '../../test-support/settings.fixture.ts';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import { createScrubWiring, registerScrub, type PiPort, type ScrubWiring } from './index.ts';
import { FOLLOWUP_TEXT } from './live/guard.ts';
import type { ThinkingBlock } from './scrub/message.ts';
import { readSettings } from './settings/read.ts';
import { configDirOf, defaultSettings, type SettingsRead } from './settings/schema.ts';

function okSettings(): SettingsRead {
  return { kind: 'ok', settings: defaultSettings() };
}

/** 配線を作る。既定は空の設定の一時ディレクトリと固定時刻で動く。 */
function scrubWiring(
  options: {
    readonly settingsDir?: string;
    readonly readSettings?: () => SettingsRead;
    readonly followUp?: (content: string) => void;
  } = {},
): ScrubWiring {
  const dir = options.settingsDir ?? settingsDirWith({}, 'thinking-scrub.json');
  return createScrubWiring({
    settingsDir: dir,
    now: () => 7,
    followUp: options.followUp ?? (() => undefined),
    readSettings: options.readSettings ?? (() => readSettings(dir)),
  });
}

/** 削除の通知の 1 行を作る。 */
function removedLine(runs: number, chars: number): string {
  return `${SCRUB_REMOVED_MARK} ${runs} (${chars} chars)`;
}

type AgentMessage = MessageEndEvent['message'];

// PiPort は on と registerCommand を記録する偽物で渡す。sendMessage は何もしない。

function fakePi(): {
  readonly events: string[];
  readonly handlers: Map<string, (event: unknown, ctx?: unknown) => unknown>;
  readonly commands: Map<string, (args: string, ctx: unknown) => unknown>;
  readonly pi: PiPort;
} {
  const events: string[] = [];
  const handlers = new Map<string, (event: unknown, ctx?: unknown) => unknown>();
  const commands = new Map<string, (args: string, ctx: unknown) => unknown>();
  const pi = {
    on: (event: string, handler: (event: unknown, ctx?: unknown) => unknown) => {
      events.push(event);
      handlers.set(event, handler);
      return () => undefined;
    },
    registerCommand: (
      name: string,
      options: { readonly handler: (args: string, ctx: unknown) => unknown },
    ) => {
      commands.set(name, options.handler);
    },
    sendMessage: () => undefined,
  };
  // Reason: ExtensionAPI['on'] は overload 群で記録用の偽物を満たせないため、使う窓口だけを持つ偽物を渡す
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return { events, handlers, commands, pi: pi as PiPort };
}

function fakeCmdCtx(): {
  readonly notified: string[];
  readonly levels: (string | undefined)[];
  readonly aborts: () => number;
  readonly ctx: {
    readonly ui: {
      readonly notify: (message: string, level?: 'info' | 'warning' | 'error') => void;
    };
    readonly abort: () => void;
  };
} {
  const notified: string[] = [];
  const levels: (string | undefined)[] = [];
  let aborted = 0;
  return {
    notified,
    levels,
    aborts: () => aborted,
    ctx: {
      ui: {
        notify: (message: string, level?: 'info' | 'warning' | 'error') => {
          notified.push(message);
          levels.push(level);
        },
      },
      abort: () => {
        aborted += 1;
      },
    },
  };
}

function messageEnd(message: AgentMessage): MessageEndEvent {
  return { type: 'message_end', message };
}

function messageUpdate(message: AgentMessage): MessageUpdateEvent {
  if (message.role !== 'assistant') {
    throw new Error('messageUpdate は assistant のメッセージだけを受ける');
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

function normalizedPromptOptions(): NormalizedBuildSystemPromptOptions {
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
    prompt: 'do the task',
    systemPrompt: '',
    systemPromptOptions: normalizedPromptOptions(),
  };
}

function beforeCustom(): BeforeAgentStartEvent {
  return {
    type: 'before_agent_start',
    messageType: 'custom',
    message: {
      role: 'custom',
      customType: 'thinking-scrub',
      content: 'follow up',
      display: true,
      timestamp: 1,
    },
    systemPrompt: '',
    systemPromptOptions: normalizedPromptOptions(),
  };
}

function degenerateChars(): number {
  return degenerate().length - degenerateExpected().length;
}

describe('メッセージ終了時の除去', () => {
  it('(boundary) 退化のない thinking → 何も返さない', () => {
    const wiring = scrubWiring();
    const message = assistantMessage({
      content: [
        {
          type: 'thinking',
          thinking: NORMAL_THINKING,
          thinkingSignature: 'reasoning_content',
        },
      ],
    });
    expect(wiring.onMessageEnd(messageEnd(message))).toBeUndefined();
  });

  it('(boundary) 設定が無効 → 何も返さず状態も増えない', () => {
    const dir = settingsDirWith({ enabled: false }, 'thinking-scrub.json');
    const wiring = scrubWiring({ settingsDir: dir });
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeUndefined();
    expect(wiring.getStatus().removed).toBe(0);
  });

  it('(error) 設定が壊れている → 既定で差し替える', () => {
    const dir = settingsDirWith('{', 'thinking-scrub.json');
    const wiring = scrubWiring({ settingsDir: dir, readSettings: () => readSettings(dir) });
    const result = wiring.onMessageEnd(messageEnd(assistantMessage()));
    expect(result).toBeDefined();
    expect(wiring.getStatus().failures).toBe(0);
    expect(wiring.getStatus().removed).toBe(1);
  });

  it('(happy) 2 回の退化したメッセージ → removed が 2 回分になり lastAt が記録される', () => {
    const wiring = scrubWiring();
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    expect(wiring.getStatus().removed).toBe(2);
    expect(wiring.getStatus().lastAt).toBe(7);
  });
});

describe('生成中の監視', () => {
  it('(boundary) minThinking 未満の更新 → 設定を読み直さず abort しない', () => {
    let calls = 0;
    const wiring = scrubWiring({
      readSettings: () => {
        calls += 1;
        return okSettings();
      },
    });
    expect(calls).toBe(1);
    const thinking = thinkingWithRun(defaultSettings().live.minThinking).slice(
      0,
      defaultSettings().live.minThinking - 1,
    );
    const fake = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(thinking, 'reasoning_content')),
      fake.ctx,
    );
    expect(calls).toBe(1);
    expect(fake.aborts()).toBe(0);
  });

  it('(boundary) 前回から scanEvery 未満の更新 → 読み直さず abort しない', () => {
    let calls = 0;
    const wiring = scrubWiring({
      readSettings: () => {
        calls += 1;
        return okSettings();
      },
    });
    expect(calls).toBe(1);
    const base = thinkingWithRun(defaultSettings().live.minThinking);
    const first = fakeCmdCtx();
    wiring.onMessageUpdate(messageUpdate(assistantThinking(base, 'reasoning_content')), first.ctx);
    expect(first.aborts()).toBe(1);
    expect(calls).toBe(2);
    const extended = `${base}${'x'.repeat(defaultSettings().live.scanEvery - 1)}`;
    const second = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(extended, 'reasoning_content')),
      second.ctx,
    );
    expect(calls).toBe(2);
    expect(second.aborts()).toBe(0);
  });

  it('(happy) scanEvery 以上の退化した更新 → 設定を読み直し abort する', () => {
    let calls = 0;
    const wiring = scrubWiring({
      readSettings: () => {
        calls += 1;
        return okSettings();
      },
    });
    expect(calls).toBe(1);
    const fake = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(
        assistantThinking(thinkingWithRun(defaultSettings().live.minThinking), 'reasoning_content'),
      ),
      fake.ctx,
    );
    expect(calls).toBe(2);
    expect(fake.aborts()).toBe(1);
  });

  it('(boundary) maxAborts に達した後の更新 → 読み直さず abort しない', () => {
    let calls = 0;
    const wiring = scrubWiring({
      readSettings: () => {
        calls += 1;
        return okSettings();
      },
    });
    expect(calls).toBe(1);
    wiring.onMessageUpdate(
      messageUpdate(
        assistantThinking(thinkingWithRun(defaultSettings().live.minThinking), 'reasoning_content'),
      ),
      fakeCmdCtx().ctx,
    );
    wiring.onMessageUpdate(
      messageUpdate(
        assistantThinking(
          thinkingWithRun(defaultSettings().live.minThinking + defaultSettings().live.scanEvery),
          'reasoning_content',
        ),
      ),
      fakeCmdCtx().ctx,
    );
    expect(calls).toBe(3);
    const fake = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(
        assistantThinking(
          thinkingWithRun(
            defaultSettings().live.minThinking + defaultSettings().live.scanEvery * 2,
          ),
          'reasoning_content',
        ),
      ),
      fake.ctx,
    );
    expect(calls).toBe(3);
    expect(fake.aborts()).toBe(0);
  });

  it('(boundary) 設定が無効 → 間隔ごとに 1 回読み abort しない', () => {
    let calls = 0;
    const wiring = scrubWiring({
      readSettings: (): SettingsRead => {
        calls += 1;
        return { kind: 'ok', settings: { ...defaultSettings(), enabled: false } };
      },
    });
    expect(calls).toBe(1);
    const base = thinkingWithRun(defaultSettings().live.minThinking);
    const first = fakeCmdCtx();
    wiring.onMessageUpdate(messageUpdate(assistantThinking(base, 'reasoning_content')), first.ctx);
    expect(calls).toBe(2);
    expect(first.aborts()).toBe(0);
    const extended = `${base}${'x'.repeat(defaultSettings().live.scanEvery)}`;
    const second = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(extended, 'reasoning_content')),
      second.ctx,
    );
    expect(calls).toBe(3);
    expect(second.aborts()).toBe(0);
    const third = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(`${extended}x`, 'reasoning_content')),
      third.ctx,
    );
    expect(calls).toBe(3);
    expect(third.aborts()).toBe(0);
  });

  it('(happy) off の後の更新 → キャッシュが効いて abort しない', () => {
    const dir = tempDir();
    let calls = 0;
    const wiring = scrubWiring({
      settingsDir: dir,
      readSettings: () => {
        calls += 1;
        return readSettings(dir);
      },
    });
    expect(calls).toBe(1);
    const first = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(
        assistantThinking(thinkingWithRun(defaultSettings().live.minThinking), 'reasoning_content'),
      ),
      first.ctx,
    );
    expect(calls).toBe(2);
    expect(first.aborts()).toBe(1);
    wiring.onCommand('off', fakeCmdCtx().ctx);
    expect(calls).toBe(3);
    const second = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(
        assistantThinking(
          thinkingWithRun(defaultSettings().live.minThinking + defaultSettings().live.scanEvery),
          'reasoning_content',
        ),
      ),
      second.ctx,
    );
    expect(calls).toBe(4);
    expect(second.aborts()).toBe(0);
  });

  it('(happy) message_end の後の更新 → 新しい設定の閾値で判定する', () => {
    const custom = {
      ...defaultSettings(),
      live: { ...defaultSettings().live, minThinking: 5000 },
    };
    const dir = settingsDirWith(custom, 'thinking-scrub.json');
    let calls = 0;
    const wiring = scrubWiring({
      settingsDir: dir,
      readSettings: () => {
        calls += 1;
        return readSettings(dir);
      },
    });
    expect(calls).toBe(1);
    writeFileSync(join(dir, 'thinking-scrub.json'), JSON.stringify(defaultSettings()));
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    expect(calls).toBe(2);
    const fake = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(thinkingWithRun(6000), 'reasoning_content')),
      fake.ctx,
    );
    expect(calls).toBe(2);
    expect(fake.aborts()).toBe(0);
  });

  it('(boundary) 署名のない thinking の更新 → ランがあれば abort する', () => {
    const wiring = scrubWiring();
    const fake = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(thinkingWithRun(defaultSettings().live.minThinking))),
      fake.ctx,
    );
    expect(fake.aborts()).toBe(1);
  });
});

describe('実行の終わり', () => {
  it('(happy) abort 後の agent_settled → フォローアップを 1 回だけ送る', () => {
    const sent: string[] = [];
    const fake = fakePi();
    registerScrub(fake.pi, {
      settingsDir: tempDir(),
      now: () => 7,
      followUp: (content) => sent.push(content),
      readSettings: () => okSettings(),
    });
    const update = fake.handlers.get('message_update');
    const settled = fake.handlers.get('agent_settled');
    if (update === undefined || settled === undefined) {
      throw new Error('handlers must exist');
    }
    let aborted = 0;
    const ctx = {
      abort: () => {
        aborted += 1;
      },
    };
    update(
      messageUpdate(
        assistantThinking(thinkingWithRun(defaultSettings().live.minThinking), 'reasoning_content'),
      ),
      ctx,
    );
    expect(aborted).toBe(1);
    settled(agentSettled(true), {});
    settled(agentSettled(true), {});
    expect(sent).toEqual([FOLLOWUP_TEXT]);
  });
  it('(boundary) aborted が false → 何も送らない', () => {
    const sent: string[] = [];
    const wiring = scrubWiring({ followUp: (content) => sent.push(content) });
    const fake = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(
        assistantThinking(thinkingWithRun(defaultSettings().live.minThinking), 'reasoning_content'),
      ),
      fake.ctx,
    );
    expect(fake.aborts()).toBe(1);
    wiring.onAgentSettled(agentSettled(false));
    expect(sent).toHaveLength(0);
  });

  it('(boundary) pending がない → 何も送らない', () => {
    const sent: string[] = [];
    const wiring = scrubWiring({ followUp: (content) => sent.push(content) });
    wiring.onAgentSettled(agentSettled(true));
    expect(sent).toHaveLength(0);
  });
});

function wiringAtLimit(): ScrubWiring {
  const wiring = scrubWiring();
  const live = defaultSettings().live;
  const lengths = [
    live.minThinking,
    live.minThinking + live.scanEvery,
    live.minThinking + live.scanEvery * 2,
  ];
  for (const length of lengths) {
    wiring.onMessageUpdate(
      messageUpdate(assistantThinking(thinkingWithRun(length), 'reasoning_content')),
      fakeCmdCtx().ctx,
    );
  }
  return wiring;
}

describe('ユーザーの合図', () => {
  it('(boundary) 上限に達した後に custom の合図 → 戻らず abort しない', () => {
    const wiring = wiringAtLimit();
    wiring.onBeforeAgentStart(beforeCustom());
    const fake = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(
        assistantThinking(
          thinkingWithRun(
            defaultSettings().live.minThinking + defaultSettings().live.scanEvery * 3,
          ),
          'reasoning_content',
        ),
      ),
      fake.ctx,
    );
    expect(fake.aborts()).toBe(0);
  });

  it('(happy) 上限に達した後に user の合図 → 戻って abort する', () => {
    const wiring = wiringAtLimit();
    wiring.onBeforeAgentStart(beforeUser());
    const fake = fakeCmdCtx();
    wiring.onMessageUpdate(
      messageUpdate(
        assistantThinking(thinkingWithRun(defaultSettings().live.minThinking), 'reasoning_content'),
      ),
      fake.ctx,
    );
    expect(fake.aborts()).toBe(1);
  });
});

describe('実行の終わりの通知', () => {
  it('(happy) 2 回の退化した message_end の後の agent_end → 1 回通知し回数と文字数を示す', () => {
    const wiring = scrubWiring();
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    const { notified, levels, ctx } = fakeCmdCtx();
    wiring.onAgentEnd(ctx);
    const runs = 2;
    const chars = degenerateChars() * runs;
    expect(notified).toHaveLength(1);
    expect(notified.at(0)).toBe(removedLine(runs, chars));
    expect(levels.at(0)).toBe('info');
  });

  it('(empty) 何も消していない agent_end → 通知しない', () => {
    const wiring = scrubWiring();
    const { notified, ctx } = fakeCmdCtx();
    wiring.onAgentEnd(ctx);
    expect(notified).toHaveLength(0);
  });

  it('(boundary) show が false → 通知しない', () => {
    const dir = settingsDirWith({ enabled: true, show: false }, 'thinking-scrub.json');
    const wiring = scrubWiring({ settingsDir: dir, readSettings: () => readSettings(dir) });
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    const { notified, ctx } = fakeCmdCtx();
    wiring.onAgentEnd(ctx);
    expect(notified).toHaveLength(0);
  });

  it('(boundary) 除去した実行の前後に除去なしの実行がある → 中央の実行だけ通知する', () => {
    const wiring = scrubWiring();
    const { notified, ctx } = fakeCmdCtx();
    const counts: number[] = [];
    const run = (): void => {
      const before = notified.length;
      wiring.onAgentEnd(ctx);
      counts.push(notified.length - before);
    };

    run();
    wiring.onMessageEnd(messageEnd(assistantMessage()));
    run();
    run();

    expect(counts).toEqual([0, 1, 0]);
  });

  it('(happy) 通知後の次の実行 → その実行の分だけ通知する', () => {
    const wiring = scrubWiring();
    wiring.onMessageEnd(messageEnd(assistantMessage()));
    wiring.onMessageEnd(messageEnd(assistantMessage()));
    const { notified, ctx } = fakeCmdCtx();
    wiring.onAgentEnd(ctx);
    wiring.onMessageEnd(messageEnd(assistantMessage()));
    wiring.onAgentEnd(ctx);
    expect(notified).toHaveLength(2);
    expect(notified.at(1)).toBe(removedLine(1, degenerateChars()));
  });

  it('(error) message_end で例外 → failures が 1 増え通知しない', () => {
    const wiring = scrubWiring();
    const block: ThinkingBlock = { type: 'thinking', thinking: '' };
    Object.defineProperty(block, 'thinking', {
      get() {
        throw new Error('boom');
      },
    });
    const message: AgentMessage = assistantMessage({ content: [block] });
    expect(wiring.onMessageEnd(messageEnd(message))).toBeUndefined();
    expect(wiring.getStatus().failures).toBe(1);
    const { notified, ctx } = fakeCmdCtx();
    wiring.onAgentEnd(ctx);
    expect(notified).toHaveLength(0);
  });
});

describe('二工程', () => {
  it('(happy) message_end の後に agent_end → 除去が 1 回分として 1 行通知される', () => {
    const prefix = DEGENERATE_PREFIX;
    const suffix = DEGENERATE_SUFFIX;
    const doubleReturn = '\n\n';
    const thinking = `${prefix}${`${doubleReturn}${DEGENERATE_UNIT}`.repeat(5)}${suffix}`;
    const wiring = scrubWiring();
    const result = wiring.onMessageEnd(
      messageEnd(
        assistantMessage({
          content: [{ type: 'thinking', thinking, thinkingSignature: 'reasoning_content' }],
        }),
      ),
    );
    expect(result).toBeDefined();
    const { notified, levels, ctx } = fakeCmdCtx();
    wiring.onAgentEnd(ctx);
    expect(notified).toHaveLength(1);
    expect(notified.at(0)).toContain(`${SCRUB_REMOVED_MARK} 1`);
    expect(levels.at(0)).toBe('info');
  });
});

describe('設定の読み込み', () => {
  it('(happy) 3 グループに独自の調整値がある設定ファイル → その値が反映される', () => {
    const custom = {
      ...defaultSettings(),
      live: {
        ...defaultSettings().live,
        minThinking: 5000,
        scanEvery: 1000,
        tail: 8000,
        maxAborts: 4,
      },
      sentence: {
        ...defaultSettings().sentence,
        minCycles: 4,
        minRunChars: 300,
        maxPeriodUnits: 32,
      },
      char: {
        ...defaultSettings().char,
        minPeriod: 5,
        maxPeriod: 100,
        minRepeats: 4,
        minLength: 30,
      },
    };
    const dir = settingsDirWith(custom, 'thinking-scrub.json');
    expect(readSettings(dir)).toEqual({ kind: 'ok', settings: custom });
  });

  it('(empty) 設定ファイルがない → 除去と報告が有効な既定値で動く', () => {
    const dir = tempDir();
    expect(readSettings(dir)).toEqual({ kind: 'ok', settings: defaultSettings() });
    const wiring = scrubWiring({ settingsDir: dir, readSettings: () => readSettings(dir) });
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
    const { notified, ctx } = fakeCmdCtx();
    wiring.onAgentEnd(ctx);
    expect(notified).toHaveLength(1);
  });

  it('(error) 設定ファイルがディレクトリ → 読み取り不能として broken になる', () => {
    const dir = tempDir();
    mkdirSync(join(dir, 'thinking-scrub.json'));
    const read = readSettings(dir);
    expect(read.kind).toBe('broken');
    if (read.kind === 'broken') {
      expect(read.reason).toContain('could not read');
    }
  });
});

describe('コマンドの実行', () => {
  it('(happy) off → enabled が false になり次の message_end が何も返さない', () => {
    const dir = tempDir();
    const wiring = scrubWiring({ settingsDir: dir, readSettings: () => readSettings(dir) });
    wiring.onCommand('off', fakeCmdCtx().ctx);
    expect(JSON.parse(readFileSync(join(dir, 'thinking-scrub.json'), 'utf8'))).toEqual({
      ...defaultSettings(),
      enabled: false,
    });
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeUndefined();
  });

  it('(boundary) 壊れた設定ファイルに on → 既定の 3 グループと enabled true のファイルになる', () => {
    const dir = settingsDirWith('{', 'thinking-scrub.json');
    const wiring = scrubWiring({ settingsDir: dir, readSettings: () => readSettings(dir) });
    wiring.onCommand('on', fakeCmdCtx().ctx);
    expect(JSON.parse(readFileSync(join(dir, 'thinking-scrub.json'), 'utf8'))).toEqual({
      ...defaultSettings(),
      enabled: true,
    });
  });

  it('(happy) on → 次の message_end が差し替えを返す', () => {
    const dir = settingsDirWith({ enabled: false }, 'thinking-scrub.json');
    const wiring = scrubWiring({ settingsDir: dir, readSettings: () => readSettings(dir) });
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeUndefined();
    wiring.onCommand('on', fakeCmdCtx().ctx);
    expect(wiring.onMessageEnd(messageEnd(assistantMessage()))).toBeDefined();
  });

  it('(empty) 引数なし → 状態を改行で区切った複数行で通知する', () => {
    const wiring = scrubWiring();
    const { notified, ctx } = fakeCmdCtx();
    wiring.onCommand('', ctx);
    expect(notified).toHaveLength(1);
    expect(notified[0]?.split('\n')).toHaveLength(4);
  });

  it('(happy) 独自の調整値がある拡張側で hide → 報告表示だけが無効になり作業ディレクトリ側は変わらない', () => {
    const extensionRoot = tempDir();
    const extensionModuleDir = join(extensionRoot, '.pi', 'extensions', 'thinking-scrub');
    const extensionConfigDir = configDirOf(extensionModuleDir);
    mkdirSync(extensionConfigDir, { recursive: true });
    const extensionFile = join(extensionConfigDir, 'thinking-scrub.json');
    writeFileSync(
      extensionFile,
      JSON.stringify({ enabled: true, show: true, live: { minThinking: 5000 } }),
    );
    const workRoot = tempDir();
    const workConfigDir = join(workRoot, '.pi', 'config');
    mkdirSync(workConfigDir, { recursive: true });
    const workFile = join(workConfigDir, 'thinking-scrub.json');
    writeFileSync(workFile, JSON.stringify({ enabled: false, show: true }));
    const workBefore = readFileSync(workFile, 'utf8');
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(workRoot);
    try {
      const wiring = scrubWiring({
        settingsDir: extensionConfigDir,
        readSettings: () => readSettings(extensionConfigDir),
      });
      wiring.onCommand('hide', fakeCmdCtx().ctx);
      expect(JSON.parse(readFileSync(extensionFile, 'utf8'))).toEqual({
        ...defaultSettings(),
        enabled: true,
        show: false,
        live: { ...defaultSettings().live, minThinking: 5000 },
      });
      expect(readFileSync(workFile, 'utf8')).toBe(workBefore);
    } finally {
      cwd.mockRestore();
    }
  });

  it.each([
    ['off', false],
    ['on', true],
  ] as const)('(boundary) %s → 既存の show false が保たれる', (command, enabled) => {
    const dir = settingsDirWith({ enabled: !enabled, show: false }, 'thinking-scrub.json');
    const wiring = scrubWiring({ settingsDir: dir, readSettings: () => readSettings(dir) });
    wiring.onCommand(command, fakeCmdCtx().ctx);
    expect(JSON.parse(readFileSync(join(dir, 'thinking-scrub.json'), 'utf8'))).toEqual({
      ...defaultSettings(),
      enabled,
      show: false,
    });
  });

  it.each([
    ['off', false],
    ['on', true],
  ] as const)('(boundary) %s → 独自キーが残り enabled が切り替わる', (command, enabled) => {
    const dir = settingsDirWith(
      { customTop: 'kept', live: { customLive: 'kept' } },
      'thinking-scrub.json',
    );
    const wiring = scrubWiring({ settingsDir: dir, readSettings: () => readSettings(dir) });
    wiring.onCommand(command, fakeCmdCtx().ctx);
    expect(JSON.parse(readFileSync(join(dir, 'thinking-scrub.json'), 'utf8'))).toEqual({
      ...defaultSettings(),
      customTop: 'kept',
      enabled,
      live: { ...defaultSettings().live, customLive: 'kept' },
    });
  });

  it('(error) 有効な設定を読み込んだ後で書き込めない → 成功を通知せず内容を変えない', () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return;
    const dir = settingsDirWith(defaultSettings(), 'thinking-scrub.json');
    const file = join(dir, 'thinking-scrub.json');
    const before = readFileSync(file, 'utf8');
    chmodSync(file, 0o444);
    try {
      const wiring = scrubWiring({ settingsDir: dir, readSettings: () => readSettings(dir) });
      const { notified, levels, ctx } = fakeCmdCtx();
      wiring.onCommand('hide', ctx);
      expect(notified).toHaveLength(1);
      expect(levels.at(0)).toBe('warning');
      expect(notified.at(0)).toContain('could not write');
      expect(notified.at(0)).not.toContain('thinking-scrub: hide');
      expect(readFileSync(file, 'utf8')).toBe(before);
    } finally {
      chmodSync(file, 0o644);
    }
  });
});

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type {
  ContextUsage,
  ExtensionContext,
  SessionBeforeCompactEvent,
  SessionEntry,
} from '@earendil-works/pi-coding-agent';
import { llmUsage } from './llm-usage.fixture.ts';
import { modelFake } from './model.fixture.ts';
import { sessionWithTurns, createSessionFixture } from './session-entries.fixture.ts';
import { settingsDirWith } from '../../test-support/settings.fixture.ts';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import { usageText } from './command/precompact.ts';
import { createPrecompactWiring, type PiPort, type PrecompactCtx } from './index.ts';
import { prepareFromProjection } from './prepare/copied.ts';
import type { PreparedCompaction, PreparedMessage } from './prepare/types.ts';
import { projectEntries, registryFake } from './prepared.fixture.ts';
import { NO_MODEL_REASON, type SessionPort, type SummaryCtx } from './run/ports.ts';
import { DEFAULT_THRESHOLD_RATIO, LEAD_RATIO, RESERVE_TOKENS } from './settings/constants.ts';
import { readSettings, writeEnabled } from './settings/read.ts';
import { configDirOf, type Settings } from './settings/schema.ts';
import {
  brokenText,
  chatText,
  failureText,
  FALLBACK_TEXT,
  noticeText,
  statusLine,
  type NotifiableStatus,
} from './ui/status.ts';

const CONTEXT_WINDOW = 10_000;
const THRESHOLD_RATIO = DEFAULT_THRESHOLD_RATIO;
const THRESHOLD_TOKENS = Math.floor(THRESHOLD_RATIO * CONTEXT_WINDOW);
const LEAD_TOKENS = Math.floor((THRESHOLD_RATIO - LEAD_RATIO / 2) * CONTEXT_WINDOW);
const KEEP_RECENT_TOKENS = 1_500;
const SESSION_ID = 'sess-1';
const BOOM = 'boom';

function settingsDocument(overrides: Partial<Settings> = {}): Record<string, unknown> {
  return { keepRecentTokens: KEEP_RECENT_TOKENS, thresholdRatio: THRESHOLD_RATIO, ...overrides };
}

function contextUsageOf(tokens: number | null): ContextUsage {
  return { tokens, contextWindow: CONTEXT_WINDOW, percent: null };
}

function compactOk(): SummaryCtx['compactFn'] {
  return async (preparation) => okResult(preparation);
}

function compactOnceOk(): SummaryCtx['compactFn'] {
  const ok = compactOk();
  let calls = 0;
  return async (...args: Parameters<SummaryCtx['compactFn']>) => {
    calls += 1;
    if (calls === 1) {
      return ok(...args);
    }
    throw new Error(BOOM);
  };
}

interface CtxSetup {
  readonly ctx: PrecompactCtx;
  readonly notified: { readonly message: string; readonly type: string | undefined }[];
  readonly statuses: (string | undefined)[];
}

function fakeCtx(options: {
  readonly branch: readonly SessionEntry[];
  readonly sessionId?: string;
  readonly usage?: ContextUsage | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly model?: ExtensionContext['model'];
  readonly throws?: 'projection' | 'branch' | 'usage';
  readonly notifyThrows?: boolean;
}): CtxSetup {
  const notified: { message: string; type: string | undefined }[] = [];
  const statuses: (string | undefined)[] = [];
  const sessionId = options.sessionId ?? SESSION_ID;
  const branch = options.branch;
  const manager: SessionPort = {
    buildSessionProjection: () => {
      if (options.throws === 'projection') {
        throw new Error(BOOM);
      }
      return {
        entries: projectEntries(branch).map((entry) => ({
          sourceEntry: entry.sourceEntry,
          messages: [...entry.messages],
        })),
        messages: [],
        thinkingLevel: 'off',
        model: null,
      };
    },
    getBranch: () => {
      if (options.throws === 'branch') {
        throw new Error(BOOM);
      }
      return [...branch];
    },
    getSessionId: () => {
      return sessionId;
    },
  };
  const ctx: PrecompactCtx = {
    sessionManager: manager,
    model: 'model' in options ? options.model : modelFake(CONTEXT_WINDOW),
    modelRegistry: registryFake(),
    thinkingLevel: 'medium',
    getContextUsage: () => {
      if (options.throws === 'usage') {
        throw new Error(BOOM);
      }
      return options.usage;
    },
    signal: options.signal,
    ui: {
      notify: (message: string, type?: 'info' | 'warning' | 'error') => {
        if (options.notifyThrows === true) {
          throw new Error(BOOM);
        }
        notified.push({ message, type });
      },
      setStatus: (_key: string, text: string | undefined) => {
        statuses.push(text);
      },
    },
  };
  return { ctx, notified, statuses };
}

function fakePi(piEnabled = true): PiPort {
  const impl = { getSettings: () => ({ compaction: { enabled: piEnabled } }) };
  // Reason: PiPort の偽物は getSettings だけを実装する。on と registerCommand は配線が呼ばない
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const pi = impl as unknown as PiPort;
  return pi;
}

function wiringWith(
  options: {
    readonly settingsDir?: string;
    readonly compactFn?: SummaryCtx['compactFn'];
    readonly piEnabled?: boolean;
    readonly now?: () => number;
  } = {},
) {
  return createPrecompactWiring(fakePi(options.piEnabled ?? true), {
    settingsDir:
      options.settingsDir ?? settingsDirWith(settingsDocument(), 'context-precompact.json'),
    now: options.now ?? (() => 0),
    compactFn: options.compactFn ?? compactOk(),
  });
}

function matchingPreparation(
  branch: readonly SessionEntry[],
  keepRecentTokens = KEEP_RECENT_TOKENS,
) {
  const theirs = prepareFromProjection({
    projectedEntries: projectEntries(branch),
    pathEntries: branch,
    settings: {
      enabled: true,
      reserveTokens: RESERVE_TOKENS,
      keepRecentTokens,
    },
    tokensBefore: LEAD_TOKENS,
  });
  if (theirs === undefined) {
    throw new Error('expected preparation must exist');
  }
  return theirs;
}

/** 本文だけを差し替えた先頭メッセージを含む列を返す */
function changedFirstText(messages: readonly PreparedMessage[]): readonly PreparedMessage[] {
  const [first, ...rest] = messages;
  if (first === undefined || (first.role !== 'user' && first.role !== 'assistant')) {
    throw new Error('a user or assistant message must exist');
  }
  return [{ ...first, content: [{ type: 'text', text: 'different' }] }, ...rest];
}

/** 先頭と 2 番目のメッセージの順序を入れ替える */
function swappedFirstTwo(messages: readonly PreparedMessage[]): readonly PreparedMessage[] {
  const [first, second, ...rest] = messages;
  if (first === undefined || second === undefined) {
    throw new Error('two messages must exist');
  }
  return [second, first, ...rest];
}

/** ターン先頭のメッセージが複数ある分割ターンの列を返す */
function splitTurnBranch(): readonly SessionEntry[] {
  const session = createSessionFixture();
  return [
    session.user('u'.repeat(4000)),
    session.toolCall('read', 'a'.repeat(4000)),
    session.toolCall('read', 'b'.repeat(4000)),
  ];
}

function compactEvent(
  preparation: ReturnType<typeof matchingPreparation>,
  branch: readonly SessionEntry[],
): SessionBeforeCompactEvent {
  const event: SessionBeforeCompactEvent = {
    type: 'session_before_compact',
    preparation: {
      ...preparation,
      messagesToSummarize: [...preparation.messagesToSummarize],
      turnPrefixMessages: [...preparation.turnPrefixMessages],
    },
    branchEntries: [...branch],
    reason: 'threshold',
    willRetry: false,
    signal: new AbortController().signal,
  };
  return event;
}

/** 内容や順序の違う準備を Pi に渡し、不一致の通知と破棄を確かめる */
async function expectCompareFallback(
  branch: readonly SessionEntry[],
  keepRecentTokens: number,
  change: (prepared: PreparedCompaction) => PreparedCompaction,
): Promise<void> {
  const ready = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
  const wiring = wiringWith({
    settingsDir: settingsDirWith(settingsDocument({ keepRecentTokens }), 'context-precompact.json'),
  });
  await wiring.onTurnEnd(ready.ctx);
  await wiring.flush();
  const hot = fakeCtx({ branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
  const event = compactEvent(change(matchingPreparation(branch, keepRecentTokens)), branch);
  expect(wiring.onSessionBeforeCompact(event, hot.ctx)).toBeUndefined();
  expect(hot.notified).toContainEqual({ message: FALLBACK_TEXT, type: 'warning' });
  expect(wiring.getState().prepared).toBeUndefined();
}

function appliedChat(before: number, after: number): string {
  const status: NotifiableStatus = { kind: 'applied', before, after };
  return chatText(status);
}

type Wiring = ReturnType<typeof createPrecompactWiring>;

interface Entry {
  readonly name: string;
  readonly run: (
    wiring: Wiring,
    ctx: PrecompactCtx,
    branch: readonly SessionEntry[],
  ) => Promise<readonly unknown[] | undefined>;
}

const TURN_END: Entry = {
  name: 'turn_end',
  run: async (wiring, ctx) => (await wiring.onTurnEnd(ctx))?.entries,
};

const BEFORE_SETTLE: Entry = {
  name: 'agent_before_settle',
  run: async (wiring, ctx) => wiring.onBeforeSettle(ctx)?.entries,
};

const SESSION_BEFORE_COMPACT: Entry = {
  name: 'session_before_compact',
  run: async (wiring, ctx, branch) => {
    const outcome = wiring.onSessionBeforeCompact(
      compactEvent(matchingPreparation(branch), branch),
      ctx,
    );
    return outcome?.compaction === undefined ? undefined : [outcome.compaction];
  },
};

const APPLY_ENTRIES: readonly Entry[] = [TURN_END, BEFORE_SETTLE];
const GUARD_ENTRIES: readonly Entry[] = [TURN_END, BEFORE_SETTLE, SESSION_BEFORE_COMPACT];

describe('設定ファイルの読み書き', () => {
  it('(empty) context-precompact.json がない → 有効・保持20,000トークン・適用比率0.8の既定値になる', () => {
    expect(readSettings(tempDir())).toEqual({
      kind: 'ok',
      settings: { enabled: true, keepRecentTokens: 20_000, thresholdRatio: 0.8 },
    });
  });

  it('(happy) enabled を false にした context-precompact.json がある → enabled が false になる', () => {
    const read = readSettings(
      settingsDirWith(settingsDocument({ enabled: false }), 'context-precompact.json'),
    );
    if (read.kind !== 'ok') {
      throw new Error('settings must be readable');
    }
    expect(read.settings.enabled).toBe(false);
  });

  it('(error) 壊れた JSON がある → broken を返す', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'context-precompact.json'), '{');
    expect(readSettings(dir).kind).toBe('broken');
  });

  it('(happy) ファイルがない dir に enabled を書く → 読み直すとその値になる', () => {
    const dir = tempDir();
    expect(writeEnabled(dir, false).kind).toBe('ok');
    const read = readSettings(dir);
    if (read.kind !== 'ok') {
      throw new Error('settings must be readable');
    }
    expect(read.settings.enabled).toBe(false);
  });
});

describe('準備の適用', () => {
  it.each(APPLY_ENTRIES)(
    '(happy) 自動の準備があり比率がしきい値以上なら → $name が draft を 1 件返す',
    async ({ run }) => {
      const { branch } = sessionWithTurns(3);
      const wiring = wiringWith();
      const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onTurnEnd(lead.ctx);
      await wiring.flush();
      const ready = wiring.getState().prepared;
      if (ready === undefined) {
        throw new Error('prepared must be ready');
      }
      const hot = fakeCtx({ branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
      const draftEntries = await run(wiring, hot.ctx, branch);
      expect(draftEntries).toHaveLength(1);
      expect(draftEntries?.[0]).toMatchObject({ type: 'compaction' });
      const applied = appliedChat(THRESHOLD_TOKENS, ready.tokensAfter);
      expect(hot.notified).toContainEqual({ message: applied, type: 'info' });
      expect(hot.statuses.at(-1)).toBe(applied);
      expect(wiring.getState().lastAppliedTokens).toBe(ready.tokensAfter);
    },
  );

  it.each(APPLY_ENTRIES)(
    '(happy) now の準備があり比率がしきい値未満なら → $name が draft を 1 件返す',
    async ({ run }) => {
      const setup = await nowSetup();
      const ready = setup.ready;
      const cold = fakeCtx({ branch: setup.branch, usage: contextUsageOf(LEAD_TOKENS) });
      expect(await run(setup.wiring, cold.ctx, setup.branch)).toHaveLength(1);
      expect(cold.notified).toContainEqual({
        message: appliedChat(LEAD_TOKENS, ready.tokensAfter),
        type: 'info',
      });
    },
  );

  it('(error) 比率がしきい値未満なら → agent_before_settle は draft を返さない', async () => {
    const { branch } = sessionWithTurns(3);
    const ready = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    const wiring = wiringWith();
    await wiring.onTurnEnd(ready.ctx);
    await wiring.flush();
    const cold = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    expect(wiring.onBeforeSettle(cold.ctx)).toBeUndefined();
  });

  it.each(APPLY_ENTRIES)(
    '(error) 準備の印が stale なら → $name は draft を返さずフォールバックを通知する',
    async ({ run }) => {
      const { branch } = sessionWithTurns(3);
      const wiring = wiringWith();
      const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onTurnEnd(lead.ctx);
      await wiring.flush();
      const stale = fakeCtx({
        branch: branch.slice(0, -1),
        usage: contextUsageOf(THRESHOLD_TOKENS),
      });
      expect(await run(wiring, stale.ctx, branch)).toBeUndefined();
      expect(wiring.getState().prepared).toBeUndefined();
      expect(stale.notified).toContainEqual({ message: FALLBACK_TEXT, type: 'warning' });
    },
  );
});

describe('照合と Pi の境界', () => {
  it('(happy) Pi の準備と 5 項目が一致すれば → compaction を返し tokensBefore が現在値になる', async () => {
    const { branch } = sessionWithTurns(3);
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    const wiring = wiringWith();
    await wiring.onTurnEnd(lead.ctx);
    await wiring.flush();
    const prepared = wiring.getState().prepared;
    if (prepared === undefined) {
      throw new Error('prepared must be ready');
    }
    const hot = fakeCtx({ branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
    const outcome = wiring.onSessionBeforeCompact(
      compactEvent(matchingPreparation(branch), branch),
      hot.ctx,
    );
    expect(outcome?.compaction?.tokensBefore).toBe(THRESHOLD_TOKENS);
    expect(wiring.getState().status).toEqual({
      kind: 'applied',
      before: THRESHOLD_TOKENS,
      after: prepared.tokensAfter,
    });
    expect(wiring.getState().lastAppliedTokens).toBe(prepared.tokensAfter);
    expect(hot.notified).toContainEqual({
      message: appliedChat(THRESHOLD_TOKENS, prepared.tokensAfter),
      type: 'info',
    });
    expect(hot.statuses.at(-1)).toBe(appliedChat(THRESHOLD_TOKENS, prepared.tokensAfter));
  });

  it('(error) firstKept が違えば → 照合の不一致でフォールバックを通知する', async () => {
    await expectCompareFallback(sessionWithTurns(3).branch, KEEP_RECENT_TOKENS, (prepared) => ({
      ...prepared,
      firstKeptEntryId: 'other-kept',
    }));
  });

  it('(error) 要約対象の件数が同じで内容が違う → 照合の不一致でフォールバックを通知し準備を破棄する', async () => {
    await expectCompareFallback(sessionWithTurns(4).branch, KEEP_RECENT_TOKENS, (prepared) => ({
      ...prepared,
      messagesToSummarize: changedFirstText(prepared.messagesToSummarize),
    }));
  });

  it('(error) 要約対象の件数が同じで順序が違う → 照合の不一致でフォールバックを通知し準備を破棄する', async () => {
    await expectCompareFallback(sessionWithTurns(4).branch, KEEP_RECENT_TOKENS, (prepared) => ({
      ...prepared,
      messagesToSummarize: swappedFirstTwo(prepared.messagesToSummarize),
    }));
  });

  it('(error) ターン先頭の件数が同じで内容が違う → 照合の不一致でフォールバックを通知し準備を破棄する', async () => {
    await expectCompareFallback(splitTurnBranch(), 1, (prepared) => ({
      ...prepared,
      turnPrefixMessages: changedFirstText(prepared.turnPrefixMessages),
    }));
  });

  it('(error) ターン先頭の件数が同じで順序が違う → 照合の不一致でフォールバックを通知し準備を破棄する', async () => {
    await expectCompareFallback(splitTurnBranch(), 1, (prepared) => ({
      ...prepared,
      turnPrefixMessages: swappedFirstTwo(prepared.turnPrefixMessages),
    }));
  });
});

describe('要約の期限', () => {
  it('(error) 中断に応じない要約が 5 分の期限後に成功 → 準備済みにならず次の境界でも適用しない', async () => {
    const timeout = new AbortController();
    const spy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
    try {
      const { branch } = sessionWithTurns(3);
      const { compactFn, calls, release } = deferredCompact();
      const wiring = wiringWith({ compactFn });
      const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onTurnEnd(lead.ctx);
      await vi.waitFor(() => {
        expect(calls()).toBe(1);
      });
      timeout.abort();
      release();
      await wiring.flush();
      expect(spy).toHaveBeenCalledWith(300_000);
      expect(wiring.getState().status).toEqual({ kind: 'failed', reason: 'aborted' });
      expect(wiring.getState().prepared).toBeUndefined();
      const cold = fakeCtx({ branch, usage: contextUsageOf(7000) });
      expect(await wiring.onTurnEnd(cold.ctx)).toBeUndefined();
      expect(wiring.getState().prepared).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it('(boundary) 期限内に手動準備が完了し開始から 5 分を過ぎて次の境界に達する → 準備済みの要約は失効せず適用される', async () => {
    const { branch } = sessionWithTurns(3);
    let now = 0;
    const wiring = wiringWith({ now: () => now });
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('now', lead.ctx);
    await wiring.flush();
    expect(wiring.getState().prepared).toBeDefined();
    now = 300_001;
    const cold = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    expect((await wiring.onTurnEnd(cold.ctx))?.entries).toHaveLength(1);
    expect(wiring.getState().prepared).toBeUndefined();
  });
});

describe('壊れた設定の通知', () => {
  it('(error) 設定が壊れていれば → 1 回だけ通知する', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'context-precompact.json'), '{');
    const broken = readSettings(dir);
    if (broken.kind !== 'broken') {
      throw new Error('settings must be broken');
    }
    const { branch } = sessionWithTurns(3);
    const pi = fakePi();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: dir,
      now: () => 0,
      compactFn: compactOk(),
    });
    const first = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(first.ctx);
    const second = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(second.ctx);
    const expected = { message: brokenText(broken.reason), type: 'warning' };
    expect(first.notified).toContainEqual(expected);
    expect(first.notified).toHaveLength(1);
    expect(second.notified).toHaveLength(0);
    expect(wiring.getState().running).toBe(false);
  });
});

describe('要約の失敗理由', () => {
  it('(error) 2 回目の要約が失敗すると → preparing と warning の 2 通で failed になる', async () => {
    const { branch } = sessionWithTurns(3);
    const pi = fakePi();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: settingsDirWith(settingsDocument(), 'context-precompact.json'),
      now: () => 0,
      compactFn: compactOnceOk(),
    });
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(lead.ctx);
    await wiring.flush();
    expect(wiring.getState().prepared).toBeDefined();
    const hot = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('now', hot.ctx);
    await wiring.flush();
    expect(wiring.getState().status).toEqual({ kind: 'failed', reason: BOOM });
    expect(wiring.getState().prepared).toBeUndefined();
    expect(hot.notified).toEqual([
      { message: chatText({ kind: 'preparing' }), type: 'info' },
      { message: failureText(BOOM), type: 'warning' },
    ]);
  });

  it('(error) 2 回目にモデルがないと → failed の理由がモデルなしになる', async () => {
    const { branch } = sessionWithTurns(3);
    const pi = fakePi();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: settingsDirWith(settingsDocument(), 'context-precompact.json'),
      now: () => 0,
      compactFn: compactOk(),
    });
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(lead.ctx);
    await wiring.flush();
    expect(wiring.getState().prepared).toBeDefined();
    const hot = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS), model: undefined });
    await wiring.onCommand('now', hot.ctx);
    await wiring.flush();
    expect(wiring.getState().status).toEqual({ kind: 'failed', reason: NO_MODEL_REASON });
    expect(wiring.getState().prepared).toBeUndefined();
    expect(hot.notified).toEqual([
      { message: chatText({ kind: 'preparing' }), type: 'info' },
      { message: failureText(NO_MODEL_REASON), type: 'warning' },
    ]);
  });
});

describe('now の応答', () => {
  it.each([
    {
      name: '拡張が off',
      make: () =>
        wiringWith({
          settingsDir: settingsDirWith(
            settingsDocument({ enabled: false }),
            'context-precompact.json',
          ),
        }),
    },
    {
      name: 'Pi が off',
      make: () => wiringWith({ piEnabled: false }),
    },
  ] as const)(
    '(error) now で $name なら → preparing と off を通知しパスを作らない',
    async ({ make }) => {
      const { branch } = sessionWithTurns(3);
      const wiring = make();
      const setup = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onCommand('now', setup.ctx);
      await wiring.flush();
      expect(setup.notified).toEqual([
        { message: chatText({ kind: 'preparing' }), type: 'info' },
        { message: noticeText('off'), type: 'info' },
      ]);
      expect(wiring.getState().running).toBe(false);
    },
  );

  it('(empty) now で準備がなければ → nothing を通知し status が idle になる', async () => {
    const { session, branch: turns } = sessionWithTurns(3);
    const branch = [...turns, session.compaction('summary')];
    const wiring = wiringWith();
    const setup = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('now', setup.ctx);
    await wiring.flush();
    expect(setup.notified).toEqual([
      { message: chatText({ kind: 'preparing' }), type: 'info' },
      { message: noticeText('nothing'), type: 'info' },
    ]);
    expect(wiring.getState().status).toEqual({ kind: 'idle' });
  });
});

describe('コマンドの応答', () => {
  it('(happy) 引数が空なら → status 行を通知する', async () => {
    const { branch } = sessionWithTurns(3);
    const wiring = wiringWith();
    const setup = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('', setup.ctx);
    expect(setup.notified[0]?.message).toContain(`status: ${statusLine({ kind: 'idle' })}`);
  });

  it('(error) 知らない引数なら → usage を通知する', async () => {
    const { branch } = sessionWithTurns(3);
    const wiring = wiringWith();
    const setup = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('foo', setup.ctx);
    expect(setup.notified[0]?.message).toBe(usageText());
  });

  it('(happy) 独自の保持量と比率がある状態で off を渡す → enabled だけが false になり off を通知する', async () => {
    const dir = settingsDirWith(
      settingsDocument({ keepRecentTokens: 3000, thresholdRatio: 0.75 }),
      'context-precompact.json',
    );
    const wiring = wiringWith({ settingsDir: dir });
    const setup = fakeCtx({
      branch: sessionWithTurns(3).branch,
      usage: contextUsageOf(LEAD_TOKENS),
    });
    await wiring.onCommand('off', setup.ctx);
    expect(setup.notified[0]).toEqual({ message: noticeText('off'), type: undefined });
    const after = readSettings(dir);
    if (after.kind !== 'ok') {
      throw new Error('settings must stay readable');
    }
    expect(after.settings).toEqual({
      enabled: false,
      keepRecentTokens: 3000,
      thresholdRatio: 0.75,
    });
  });
  it('(happy) 拡張側の設定が無効で作業ディレクトリに別の設定がある → 拡張側の context-precompact.json だけが有効になる', async () => {
    const extensionRoot = tempDir();
    const extensionModuleDir = join(extensionRoot, '.pi', 'extensions', 'context-precompact');
    const extensionConfigDir = configDirOf(extensionModuleDir);
    mkdirSync(extensionConfigDir, { recursive: true });
    const extensionFile = join(extensionConfigDir, 'context-precompact.json');
    writeFileSync(extensionFile, JSON.stringify(settingsDocument({ enabled: false })));
    const workRoot = tempDir();
    const workConfigDir = join(workRoot, '.pi', 'config');
    mkdirSync(workConfigDir, { recursive: true });
    const workFile = join(workConfigDir, 'context-precompact.json');
    writeFileSync(
      workFile,
      JSON.stringify(settingsDocument({ enabled: true, keepRecentTokens: 7777 })),
    );
    const workBefore = readFileSync(workFile, 'utf8');
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(workRoot);
    try {
      const wiring = wiringWith({ settingsDir: extensionConfigDir });
      const setup = fakeCtx({ branch: [], usage: undefined });
      await wiring.onCommand('on', setup.ctx);
      const extension = readSettings(extensionConfigDir);
      if (extension.kind !== 'ok') {
        throw new Error('settings must be readable');
      }
      expect(extension.settings.enabled).toBe(true);
      expect(readFileSync(workFile, 'utf8')).toBe(workBefore);
    } finally {
      cwd.mockRestore();
    }
  });

  it('(error) 有効な設定を読み込んだ後で書き込めない → 警告を通知し内容を変えない', async () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return;
    const dir = settingsDirWith(settingsDocument(), 'context-precompact.json');
    const file = join(dir, 'context-precompact.json');
    const before = readFileSync(file, 'utf8');
    chmodSync(file, 0o444);
    try {
      const wiring = wiringWith({ settingsDir: dir });
      const setup = fakeCtx({ branch: [], usage: undefined });
      await wiring.onCommand('off', setup.ctx);
      expect(setup.notified).toHaveLength(1);
      expect(setup.notified[0]?.type).toBe('warning');
      expect(setup.notified[0]?.message).toContain('could not write');
      expect(readFileSync(file, 'utf8')).toBe(before);
    } finally {
      chmodSync(file, 0o644);
    }
  });

  it('(happy) on を渡す → enabled が true になり on を通知する', async () => {
    const dir = settingsDirWith(settingsDocument({ enabled: false }), 'context-precompact.json');
    const wiring = wiringWith({ settingsDir: dir });
    const setup = fakeCtx({
      branch: sessionWithTurns(3).branch,
      usage: contextUsageOf(LEAD_TOKENS),
    });
    await wiring.onCommand('on', setup.ctx);
    expect(setup.notified[0]).toEqual({ message: noticeText('on'), type: undefined });
    const after = readSettings(dir);
    if (after.kind !== 'ok') {
      throw new Error('settings must stay readable');
    }
    expect(after.settings.enabled).toBe(true);
  });

  it('(happy) now を渡す → 実行中になり preparing を通知する', async () => {
    const setup = await nowRunning();
    expect(setup.wiring.getState().running).toBe(true);
    expect(setup.wiring.getState().status).toEqual({ kind: 'preparing' });
    expect(setup.running.notified).toEqual([
      { message: chatText({ kind: 'preparing' }), type: 'info' },
    ]);
    setup.release();
    await setup.wiring.flush();
  });

  it('(error) 実行中に now を渡す → running を通知し準備を重ねない', async () => {
    const setup = await nowRunning();
    const busy = fakeCtx({ branch: setup.branch, usage: contextUsageOf(LEAD_TOKENS) });
    await setup.wiring.onCommand('now', busy.ctx);
    expect(busy.notified).toEqual([{ message: noticeText('running'), type: 'info' }]);
    expect(setup.wiring.getState().status).toEqual({ kind: 'preparing' });
    expect(setup.calls()).toBe(1);
    setup.release();
    await setup.wiring.flush();
  });
  it('(happy) 実行中の now が終わる → ready を通知する', async () => {
    const setup = await nowRunning();
    setup.release();
    await setup.wiring.flush();
    const ready = setup.wiring.getState().status;
    if (ready.kind !== 'ready') {
      throw new Error('status must be ready');
    }
    expect(setup.running.notified).toEqual([
      { message: chatText({ kind: 'preparing' }), type: 'info' },
      {
        message: chatText({ kind: 'ready', before: ready.before, after: ready.after }),
        type: 'info',
      },
    ]);
  });

  it('(error) 失敗の後に status を渡す → status 行に理由が出る', async () => {
    const { branch } = sessionWithTurns(3);
    const pi = fakePi();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: settingsDirWith(settingsDocument(), 'context-precompact.json'),
      now: () => 0,
      compactFn: async () => {
        throw new Error(BOOM);
      },
    });
    const failed = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('now', failed.ctx);
    await wiring.flush();
    const after = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('', after.ctx);
    expect(after.notified[0]?.message).toContain(
      `status: ${statusLine({ kind: 'failed', reason: BOOM })}`,
    );
  });
});

function okResult(
  preparation: Parameters<SummaryCtx['compactFn']>[0],
): Awaited<ReturnType<SummaryCtx['compactFn']>> {
  return {
    summary: 's'.repeat(400),
    firstKeptEntryId: preparation.firstKeptEntryId,
    tokensBefore: LEAD_TOKENS,
    usage: llmUsage(),
    details: { readFiles: [], modifiedFiles: [] },
  };
}
async function nowSetup(compactFn: SummaryCtx['compactFn'] = compactOk()): Promise<{
  readonly branch: readonly SessionEntry[];
  readonly wiring: ReturnType<typeof createPrecompactWiring>;
  readonly dir: string;
  readonly ready: NonNullable<
    ReturnType<ReturnType<typeof createPrecompactWiring>['getState']>['prepared']
  >;
}> {
  const { branch } = sessionWithTurns(3);
  const pi = fakePi();
  const dir = settingsDirWith(settingsDocument(), 'context-precompact.json');
  const wiring = createPrecompactWiring(pi, { settingsDir: dir, now: () => 0, compactFn });
  const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
  await wiring.onCommand('now', lead.ctx);
  await wiring.flush();
  const ready = wiring.getState().prepared;
  if (ready === undefined) {
    throw new Error('prepared must be ready');
  }
  return { branch, wiring, dir, ready };
}

function deferredCompact(): {
  readonly compactFn: SummaryCtx['compactFn'];
  readonly calls: () => number;
  readonly release: () => void;
} {
  let release!: () => void;
  let calls = 0;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const compactFn: SummaryCtx['compactFn'] = async (preparation) => {
    calls += 1;
    await gate;
    return okResult(preparation);
  };
  return { compactFn, calls: () => calls, release };
}

async function nowRunning(): Promise<{
  readonly wiring: ReturnType<typeof createPrecompactWiring>;
  readonly branch: readonly SessionEntry[];
  readonly running: CtxSetup;
  readonly calls: () => number;
  readonly release: () => void;
}> {
  const { branch } = sessionWithTurns(3);
  const pi = fakePi();
  const { compactFn, calls, release } = deferredCompact();
  const wiring = createPrecompactWiring(pi, {
    settingsDir: settingsDirWith(settingsDocument(), 'context-precompact.json'),
    now: () => 0,
    compactFn,
  });
  const running = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
  await wiring.onCommand('now', running.ctx);
  return { wiring, branch, running, calls, release };
}

describe('now の準備の適用', () => {
  it('(happy) 実行中に now を渡し、終わった後 → 次の turn_end が draft を返す', async () => {
    const { wiring, branch, release } = await nowRunning();
    const busy = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('now', busy.ctx);
    expect(busy.notified).toEqual([{ message: noticeText('running'), type: 'info' }]);
    release();
    await wiring.flush();
    const cold = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    expect((await wiring.onTurnEnd(cold.ctx))?.entries).toHaveLength(1);
  });

  it('(error) now が失敗した後に自動の準備ができても → しきい値未満の turn_end は draft を返さない', async () => {
    let calls = 0;
    const onceFails: SummaryCtx['compactFn'] = async (prep) => {
      calls += 1;
      if (calls === 1) {
        throw new Error(BOOM);
      }
      return okResult(prep);
    };
    const { branch } = sessionWithTurns(3);
    const wiring = wiringWith({ compactFn: onceFails });
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('now', lead.ctx);
    await wiring.flush();
    expect(wiring.getState().status.kind).toBe('failed');
    const auto = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(auto.ctx);
    await wiring.flush();
    const cold = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    expect(await wiring.onTurnEnd(cold.ctx)).toBeUndefined();
  });
});
describe('適用後の数', () => {
  it('(boundary) usage が不明なら → turn_end の適用前は準備時の値になる', async () => {
    const setup = await nowSetup();
    const ready = setup.ready;
    const noUsage = fakeCtx({ branch: setup.branch, usage: undefined });
    expect((await setup.wiring.onTurnEnd(noUsage.ctx))?.entries).toHaveLength(1);
    expect(setup.wiring.getState().status).toEqual({
      kind: 'applied',
      before: ready.tokensBefore,
      after: ready.tokensAfter,
    });
  });

  it('(boundary) usage が不明なら → session_before_compact の compaction の tokensBefore が準備時の値になる', async () => {
    const setup = await nowSetup();
    const noUsage = fakeCtx({ branch: setup.branch, usage: undefined });
    const outcome = setup.wiring.onSessionBeforeCompact(
      compactEvent(matchingPreparation(setup.branch), setup.branch),
      noUsage.ctx,
    );
    expect(outcome?.compaction?.tokensBefore).toBe(setup.ready.result.tokensBefore);
  });
});

describe('拡張と Pi が off の見送り', () => {
  it.each(GUARD_ENTRIES)('(error) 拡張が off なら → $name は何も返さない', async ({ run }) => {
    const setup = await nowSetup();
    writeFileSync(
      join(setup.dir, 'context-precompact.json'),
      JSON.stringify(settingsDocument({ enabled: false })),
    );
    const hot = fakeCtx({ branch: setup.branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
    expect(await run(setup.wiring, hot.ctx, setup.branch)).toBeUndefined();
  });
});

describe('取得と通知の失敗', () => {
  it.each([
    { name: 'projection', throws: 'projection' },
    { name: 'branch', throws: 'branch' },
    { name: 'usage', throws: 'usage' },
  ] as const)('(error) $name の取得が例外を投げる → failed になる', async ({ throws }) => {
    const { branch } = sessionWithTurns(3);
    const wiring = wiringWith();
    const bad = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS), throws });
    await wiring.onCommand('now', bad.ctx);
    await wiring.flush();
    expect(wiring.getState().status.kind, throws).toBe('failed');
  });
  it('(error) notify が例外を投げると → now は reject し running が戻る', async () => {
    const { branch } = sessionWithTurns(3);
    const wiring = wiringWith();
    const bad = fakeCtx({
      branch,
      usage: contextUsageOf(LEAD_TOKENS),
      notifyThrows: true,
    });
    await expect(wiring.onCommand('now', bad.ctx)).rejects.toThrow(BOOM);
    expect(wiring.getState().running).toBe(false);
  });
});

describe('session の切替', () => {
  it('(error) session を切り替えた後 → 古いパスが状態を書かない', async () => {
    const { branch } = sessionWithTurns(3);
    const pi = fakePi();
    const { compactFn, release } = deferredCompact();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: settingsDirWith(settingsDocument(), 'context-precompact.json'),
      now: () => 0,
      compactFn,
    });
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(lead.ctx);
    wiring.onSessionStart(lead.ctx);
    release();
    await wiring.flush();
    expect(wiring.getState().prepared).toBeUndefined();
    expect(wiring.getState().status).toEqual({ kind: 'idle' });
  });

  it('(error) session を切り替えた後 → 古いパスの終了が新しいパスの running を戻さない', async () => {
    const releases: (() => void)[] = [];
    const compactFn: SummaryCtx['compactFn'] = async (prep) => {
      await new Promise<void>((resolve) => {
        releases.push(resolve);
      });
      return okResult(prep);
    };
    const { branch } = sessionWithTurns(3);
    const pi = fakePi();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: settingsDirWith(settingsDocument(), 'context-precompact.json'),
      now: () => 0,
      compactFn,
    });
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(lead.ctx);
    wiring.onSessionStart(lead.ctx);
    await wiring.onTurnEnd(lead.ctx);
    await new Promise((resolve) => setTimeout(resolve, 0));
    releases[0]?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(wiring.getState().running).toBe(true);
    releases[1]?.();
    await wiring.flush();
  });

  it('(error) session を切り替える → forceApply を引き継がない', async () => {
    const setup = await nowSetup();
    setup.wiring.onSessionStart(
      fakeCtx({ branch: setup.branch, usage: contextUsageOf(LEAD_TOKENS) }).ctx,
    );
    const cold = fakeCtx({ branch: setup.branch, usage: contextUsageOf(LEAD_TOKENS) });
    expect(await setup.wiring.onTurnEnd(cold.ctx)).toBeUndefined();
  });
});

describe('壊れた設定でのコマンド', () => {
  it.each(['on', 'off'] as const)(
    '(error) 壊れた設定で $command を渡す → 警告を通知しファイルを上書きしない',
    async (command) => {
      const dir = tempDir();
      const file = join(dir, 'context-precompact.json');
      writeFileSync(file, '{');
      const wiring = wiringWith({ settingsDir: dir });
      const setup = fakeCtx({ branch: [], usage: undefined });
      await wiring.onCommand(command, setup.ctx);
      expect(setup.notified[0]?.type, command).toBe('warning');
      expect(readFileSync(file, 'utf8'), command).toBe('{');
    },
  );
});

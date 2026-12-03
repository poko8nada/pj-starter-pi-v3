import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  ContextUsage,
  ExtensionContext,
  SessionBeforeCompactEvent,
  SessionEntry,
} from '@earendil-works/pi-coding-agent';
import { llmUsage } from '../../../test/llm-usage.fixture.ts';
import { sessionWithTurns } from '../../../test/session-entries.fixture.ts';
import { settingsDirWith } from '../../../test/settings.fixture.ts';
import { tempDir } from '../../../test/temp-dir.ts';
import { usageText } from './command/precompact.ts';
import { createPrecompactWiring, type PiPort, type PrecompactCtx } from './index.ts';
import { prepareFromProjection } from './prepare/copied.ts';
import { modelFake, projectEntries, registryFake } from './prepared.fixture.ts';
import { NO_MODEL_REASON, type SessionPort, type SummaryCtx } from './run/ports.ts';
import { DEFAULT_THRESHOLD_RATIO, LEAD_RATIO, RESERVE_TOKENS } from './settings/constants.ts';
import { readSettings, writeEnabled } from './settings/read.ts';
import { defaultSettings, type Settings } from './settings/schema.ts';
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

interface PiSetup {
  readonly pi: PiPort;
  readonly events: string[];
  readonly commands: Map<string, (args: string, ctx: PrecompactCtx) => Promise<void>>;
  readonly setPiEnabled: (value: boolean) => void;
}

function fakePi(piEnabled = true): PiSetup {
  const events: string[] = [];
  const commands = new Map<string, (args: string, ctx: PrecompactCtx) => Promise<void>>();
  let enabled = piEnabled;
  const impl = {
    on: (event: string, _handler: (event: unknown, ctx: PrecompactCtx) => unknown) => {
      events.push(event);
      return () => undefined;
    },
    registerCommand: (
      name: string,
      options: { handler: (args: string, ctx: PrecompactCtx) => Promise<void> },
    ) => {
      commands.set(name, options.handler);
    },
    getSettings: () => ({ compaction: { enabled } }),
    setPiEnabled: (value: boolean) => {
      enabled = value;
    },
  };
  // Reason: ExtensionAPI['on'] は overload 群で記録用の偽物を満たせないため、使う窓口だけを持つ偽物を渡す
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const pi = impl as unknown as PiPort;
  return { pi, events, commands, setPiEnabled: impl.setPiEnabled };
}

function wiringWith(dir?: string) {
  const { pi } = fakePi();
  return createPrecompactWiring(pi, {
    settingsDir: dir ?? settingsDirWith(settingsDocument()),
    now: () => 0,
    compactFn: compactOk(),
  });
}

function matchingPreparation(branch: readonly SessionEntry[]) {
  const theirs = prepareFromProjection({
    projectedEntries: projectEntries(branch),
    pathEntries: branch,
    settings: {
      enabled: true,
      reserveTokens: RESERVE_TOKENS,
      keepRecentTokens: KEEP_RECENT_TOKENS,
    },
    tokensBefore: LEAD_TOKENS,
  });
  if (theirs === undefined) {
    throw new Error('expected preparation must exist');
  }
  return theirs;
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

function appliedChat(before: number, after: number): string {
  const status: NotifiableStatus = { kind: 'applied', before, after };
  return chatText(status);
}

type Wiring = ReturnType<typeof createPrecompactWiring>;
type EntryApply = (wiring: Wiring, ctx: PrecompactCtx) => Promise<readonly unknown[] | undefined>;
type GuardRun = (
  wiring: Wiring,
  ctx: PrecompactCtx,
  branch: readonly SessionEntry[],
) => Promise<unknown>;

const APPLY_ENTRIES: readonly { readonly name: string; readonly apply: EntryApply }[] = [
  {
    name: 'turn_end',
    apply: async (wiring, ctx) => (await wiring.onTurnEnd(ctx))?.entries,
  },
  {
    name: 'agent_before_settle',
    apply: async (wiring, ctx) => wiring.onBeforeSettle(ctx)?.entries,
  },
];

const GUARD_ENTRIES: readonly { readonly name: string; readonly run: GuardRun }[] = [
  {
    name: 'turn_end',
    run: async (wiring, ctx) => (await wiring.onTurnEnd(ctx))?.entries,
  },
  {
    name: 'agent_before_settle',
    run: async (wiring, ctx) => wiring.onBeforeSettle(ctx)?.entries,
  },
  {
    name: 'session_before_compact',
    run: async (wiring, ctx, branch) =>
      wiring.onSessionBeforeCompact(compactEvent(matchingPreparation(branch), branch), ctx)
        ?.compaction,
  },
];

describe('settings file', () => {
  it('(empty) settings.json がない → 既定の設定になる', () => {
    expect(readSettings(tempDir())).toEqual({ kind: 'ok', settings: defaultSettings() });
  });

  it('(happy) enabled を false にした settings.json がある → enabled が false になる', () => {
    const read = readSettings(settingsDirWith(settingsDocument({ enabled: false })));
    if (read.kind !== 'ok') {
      throw new Error('settings must be readable');
    }
    expect(read.settings.enabled).toBe(false);
  });

  it('(error) 壊れた JSON がある → broken を返す', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'settings.json'), '{');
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

describe('precompact apply', () => {
  it.each(APPLY_ENTRIES)(
    '(happy) 自動の準備があり比率がしきい値以上なら → $name が draft を 1 件返す',
    async ({ apply }) => {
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
      const entries = await apply(wiring, hot.ctx);
      expect(entries).toHaveLength(1);
      expect(entries?.[0]).toMatchObject({ type: 'compaction' });
      const applied = appliedChat(THRESHOLD_TOKENS, ready.tokensAfter);
      expect(hot.notified).toContainEqual({ message: applied, type: 'info' });
      expect(hot.statuses.at(-1)).toBe(applied);
      expect(wiring.getState().lastAppliedTokens).toBe(ready.tokensAfter);
    },
  );

  it.each(APPLY_ENTRIES)(
    '(happy) now の準備があり比率がしきい値未満なら → $name が draft を 1 件返す',
    async ({ apply }) => {
      const setup = await nowSetup();
      const ready = setup.ready;
      const cold = fakeCtx({ branch: setup.branch, usage: contextUsageOf(LEAD_TOKENS) });
      expect(await apply(setup.wiring, cold.ctx)).toHaveLength(1);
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
    async ({ apply }) => {
      const { branch } = sessionWithTurns(3);
      const wiring = wiringWith();
      const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onTurnEnd(lead.ctx);
      await wiring.flush();
      const stale = fakeCtx({
        branch: branch.slice(0, -1),
        usage: contextUsageOf(THRESHOLD_TOKENS),
      });
      expect(await apply(wiring, stale.ctx)).toBeUndefined();
      expect(wiring.getState().prepared).toBeUndefined();
      expect(stale.notified).toContainEqual({ message: FALLBACK_TEXT, type: 'warning' });
    },
  );
});

describe('precompact boundary', () => {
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
    const { branch } = sessionWithTurns(3);
    const ready = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    const wiring = wiringWith();
    await wiring.onTurnEnd(ready.ctx);
    await wiring.flush();
    const hot = fakeCtx({ branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
    const event = compactEvent(
      { ...matchingPreparation(branch), firstKeptEntryId: 'other-kept' },
      branch,
    );
    expect(wiring.onSessionBeforeCompact(event, hot.ctx)).toBeUndefined();
    expect(hot.notified).toContainEqual({ message: FALLBACK_TEXT, type: 'warning' });
    expect(wiring.getState().prepared).toBeUndefined();
  });
});

describe('precompact lifecycle', () => {
  it('(error) 設定が壊れていれば → 1 回だけ通知する', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'settings.json'), '{');
    const broken = readSettings(dir);
    if (broken.kind !== 'broken') {
      throw new Error('settings must be broken');
    }
    const { branch } = sessionWithTurns(3);
    const { pi } = fakePi();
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

describe('precompact failure reason', () => {
  it('(error) 2 回目の要約が失敗すると → preparing と warning の 2 通で failed になる', async () => {
    const { branch } = sessionWithTurns(3);
    const { pi } = fakePi();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: settingsDirWith(settingsDocument()),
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
    const { pi } = fakePi();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: settingsDirWith(settingsDocument()),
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

describe('precompact now response', () => {
  it.each([
    {
      name: '拡張が off',
      make: () =>
        createPrecompactWiring(fakePi().pi, {
          settingsDir: settingsDirWith(settingsDocument({ enabled: false })),
          now: () => 0,
          compactFn: compactOk(),
        }),
    },
    {
      name: 'Pi が off',
      make: () =>
        createPrecompactWiring(fakePi(false).pi, {
          settingsDir: settingsDirWith(settingsDocument()),
          now: () => 0,
          compactFn: compactOk(),
        }),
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

describe('precompact commands', () => {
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

  it('(happy) off を渡す → enabled が false になり off を通知する', async () => {
    const dir = settingsDirWith(settingsDocument());
    const wiring = createPrecompactWiring(fakePi().pi, {
      settingsDir: dir,
      now: () => 0,
      compactFn: compactOk(),
    });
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
    expect(after.settings.enabled).toBe(false);
  });

  it('(happy) on を渡す → enabled が true になり on を通知する', async () => {
    const dir = settingsDirWith(settingsDocument({ enabled: false }));
    const wiring = createPrecompactWiring(fakePi().pi, {
      settingsDir: dir,
      now: () => 0,
      compactFn: compactOk(),
    });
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
    const { pi } = fakePi();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: settingsDirWith(settingsDocument()),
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
  readonly setPiEnabled: (value: boolean) => void;
  readonly ready: NonNullable<
    ReturnType<ReturnType<typeof createPrecompactWiring>['getState']>['prepared']
  >;
}> {
  const { branch } = sessionWithTurns(3);
  const { pi, setPiEnabled } = fakePi();
  const dir = settingsDirWith(settingsDocument());
  const wiring = createPrecompactWiring(pi, { settingsDir: dir, now: () => 0, compactFn });
  const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
  await wiring.onCommand('now', lead.ctx);
  await wiring.flush();
  const ready = wiring.getState().prepared;
  if (ready === undefined) {
    throw new Error('prepared must be ready');
  }
  return { branch, wiring, dir, setPiEnabled, ready };
}

function deferredCompact(): {
  readonly compactFn: SummaryCtx['compactFn'];
  readonly release: () => void;
} {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const compactFn: SummaryCtx['compactFn'] = async (preparation) => {
    await gate;
    return okResult(preparation);
  };
  return { compactFn, release };
}

async function nowRunning(): Promise<{
  readonly wiring: ReturnType<typeof createPrecompactWiring>;
  readonly branch: readonly SessionEntry[];
  readonly running: CtxSetup;
  readonly release: () => void;
}> {
  const { branch } = sessionWithTurns(3);
  const { pi } = fakePi();
  const { compactFn, release } = deferredCompact();
  const wiring = createPrecompactWiring(pi, {
    settingsDir: settingsDirWith(settingsDocument()),
    now: () => 0,
    compactFn,
  });
  const running = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
  await wiring.onCommand('now', running.ctx);
  return { wiring, branch, running, release };
}

describe('precompact now apply', () => {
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

  it('(error) now が失敗した後 → しきい値未満の turn_end が draft を返さない', async () => {
    let calls = 0;
    const onceFails: SummaryCtx['compactFn'] = async (prep) => {
      calls += 1;
      if (calls === 1) {
        throw new Error(BOOM);
      }
      return okResult(prep);
    };
    const { branch } = sessionWithTurns(3);
    const wiring = createPrecompactWiring(fakePi().pi, {
      settingsDir: settingsDirWith(settingsDocument()),
      now: () => 0,
      compactFn: onceFails,
    });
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

describe('precompact tokens after', () => {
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

describe('precompact guards', () => {
  it.each(GUARD_ENTRIES)('(error) 拡張が off なら → $name は何も返さない', async ({ run }) => {
    const setup = await nowSetup();
    writeFileSync(
      join(setup.dir, 'settings.json'),
      JSON.stringify(settingsDocument({ enabled: false })),
    );
    const hot = fakeCtx({ branch: setup.branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
    expect(await run(setup.wiring, hot.ctx, setup.branch)).toBeUndefined();
  });
});

describe('precompact error path', () => {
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

describe('precompact session reset', () => {
  it('(error) session を切り替えた後 → 古いパスが状態を書かない', async () => {
    const { branch } = sessionWithTurns(3);
    const { pi } = fakePi();
    const { compactFn, release } = deferredCompact();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: settingsDirWith(settingsDocument()),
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
    const { pi } = fakePi();
    const wiring = createPrecompactWiring(pi, {
      settingsDir: settingsDirWith(settingsDocument()),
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

describe('precompact command edges', () => {
  it.each(['on', 'off'] as const)(
    '(error) 壊れた settings で $command → warning になる',
    async (command) => {
      const dir = tempDir();
      writeFileSync(join(dir, 'settings.json'), '{');
      const wiring = createPrecompactWiring(fakePi().pi, {
        settingsDir: dir,
        now: () => 0,
        compactFn: compactOk(),
      });
      const setup = fakeCtx({ branch: [], usage: undefined });
      await wiring.onCommand(command, setup.ctx);
      expect(setup.notified[0]?.type, command).toBe('warning');
    },
  );
});

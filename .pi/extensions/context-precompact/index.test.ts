import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { estimateTokens, sessionEntryToContextMessages } from '@earendil-works/pi-coding-agent';
import type { BoundaryResult, SessionEntry } from '@earendil-works/pi-coding-agent';
import { settingsDirWith } from '../../test-support/settings.fixture.ts';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import type { PrecompactCtx } from './index.ts';
import type { PreparedCompaction } from './prepare/types.ts';
import { registryFake } from './prepared.fixture.ts';
import { NO_MODEL_REASON, type SummaryCtx } from './run/ports.ts';
import { LEAD_RATIO } from './settings/constants.ts';
import { configDirOf, defaultSettings } from './settings/schema.ts';
import { sessionWithTurns } from './session-entries.fixture.ts';
import {
  BOOM,
  KEEP_RECENT_TOKENS,
  LEAD_TOKENS,
  THRESHOLD_RATIO,
  THRESHOLD_TOKENS,
  changedFirstText,
  compactEvent,
  contextUsageOf,
  deferredCompact,
  fakeCtx,
  nowSetup,
  okResult,
  settingsDocument,
  splitTurnBranch,
  swappedFirstTwo,
  wiringWith,
  type Wiring,
} from './wiring.fixture.ts';

type Entry = {
  readonly name: string;
  readonly run: (
    wiring: Wiring,
    ctx: PrecompactCtx,
    branch: readonly SessionEntry[],
  ) => Promise<BoundaryResult | undefined>;
};

const TURN_END: Entry = {
  name: 'turn_end',
  run: async (wiring, ctx) => wiring.onTurnEnd(ctx),
};

const BEFORE_SETTLE: Entry = {
  name: 'agent_before_settle',
  run: async (wiring, ctx) => wiring.onBeforeSettle(ctx),
};

const APPLY_ENTRIES: readonly Entry[] = [TURN_END, BEFORE_SETTLE];

/** 3 桁ごとに区切った表示を作る。期待値を実装の整形関数から作らない。 */
function grouped(value: number): string {
  return value.toLocaleString('en-US');
}

const PREPARING_NOTICE = 'precompact: preparing…';
const FALLBACK_NOTICE = 'precompact: failed; default compaction will run';
const NOTICE_ON = 'precompact: on';
const NOTICE_OFF = 'precompact: off';
const NOTICE_NOTHING = 'precompact: nothing to prepare';
const NOTICE_RUNNING = 'precompact: running';
const USAGE_TEXT = [
  'precompact usage: /precompact [status|on|off|now]',
  '/precompact        show status',
  '/precompact now    prepare once now',
  '/precompact on     enable',
  '/precompact off    disable',
].join('\n');

function readyNotice(before: number, after: number): string {
  return `precompact: ready (${grouped(before)} → ${grouped(after)})`;
}

function appliedNotice(before: number, after: number): string {
  return `precompact: applied (${grouped(before)} → ${grouped(after)})`;
}

function failureNotice(reason: string): string {
  return `precompact: failed (${reason}); default compaction will run`;
}

function statusReady(before: number, after: number): string {
  return `status: ready (${grouped(before)} → ${grouped(after)})`;
}

function statusApplied(before: number, after: number): string {
  return `status: applied (${grouped(before)} → ${grouped(after)})`;
}

/** 要約結果と残すメッセージから、実装の推定関数を使わずに残す量を見積もる。 */
function expectedTokensAfter(
  branch: readonly SessionEntry[],
  firstKeptEntryId: string,
  summary: string,
): number {
  const start = branch.findIndex((entry) => entry.id === firstKeptEntryId);
  if (start < 0) {
    throw new Error('first kept entry must exist');
  }
  let kept = 0;
  for (const entry of branch.slice(start)) {
    if (entry.type === 'compaction') {
      continue;
    }
    for (const message of sessionEntryToContextMessages(entry)) {
      if (message.role === 'system') {
        continue;
      }
      kept += estimateTokens(message);
    }
  }
  return kept + Math.ceil(summary.length / 4);
}

/** 照合不一致でフォールバックを通知し、準備を破棄して次の境界で再利用しないことを確かめる。 */
async function expectCompareFallback(
  branch: readonly SessionEntry[],
  keepRecentTokens: number,
  change: (prepared: PreparedCompaction) => PreparedCompaction,
): Promise<void> {
  const readyCtx = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
  const wiring = wiringWith({
    settingsDir: settingsDirWith(settingsDocument({ keepRecentTokens }), 'context-precompact.json'),
  });
  await wiring.onTurnEnd(readyCtx.ctx);
  await wiring.flush();
  const ready = wiring.getState().prepared;
  if (ready === undefined) {
    throw new Error('準備が必要である');
  }
  const hot = fakeCtx({ branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
  const event = compactEvent(change(ready.prepared), branch);
  expect(wiring.onSessionBeforeCompact(event, hot.ctx)).toBeUndefined();
  expect(hot.notified).toContainEqual({ message: FALLBACK_NOTICE, type: 'warning' });
  expect(wiring.getState().prepared).toBeUndefined();
  const next = fakeCtx({ branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
  expect(wiring.onBeforeSettle(next.ctx)).toBeUndefined();
}

describe('MCO.free-context-space の自動準備と適用', () => {
  it.each(APPLY_ENTRIES)(
    '準備域で一度だけ準備し $name の境界で適用域に達すると 1 件返す',
    async ({ run }) => {
      const { branch } = sessionWithTurns(3);
      const wiring = wiringWith();
      const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onTurnEnd(lead.ctx);
      expect(lead.notified).toEqual([{ message: PREPARING_NOTICE, type: 'info' }]);
      expect(lead.statuses.at(-1)).toBe(PREPARING_NOTICE);
      await wiring.flush();
      const ready = wiring.getState().prepared;
      if (ready === undefined) {
        throw new Error('準備が必要である');
      }
      const expectedAfter = expectedTokensAfter(
        branch,
        ready.result.firstKeptEntryId,
        ready.result.summary,
      );
      expect(ready.tokensBefore).toBe(LEAD_TOKENS);
      expect(ready.tokensAfter).toBe(expectedAfter);
      expect(lead.notified).toEqual([
        { message: PREPARING_NOTICE, type: 'info' },
        {
          message: readyNotice(LEAD_TOKENS, expectedAfter),
          type: 'info',
        },
      ]);
      expect(lead.notified.at(-1)?.message).toContain(
        `${grouped(LEAD_TOKENS)} → ${grouped(expectedAfter)}`,
      );
      expect(lead.statuses.at(-1)).toBe(readyNotice(LEAD_TOKENS, expectedAfter));
      const readyStatus = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onCommand('status', readyStatus.ctx);
      expect(readyStatus.notified[0]?.message).toContain('prepared: yes');
      expect(readyStatus.notified[0]?.message).toContain('lastApplied: none');
      expect(readyStatus.notified[0]?.message).toContain(statusReady(LEAD_TOKENS, expectedAfter));

      const stillLead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      expect(await wiring.onTurnEnd(stillLead.ctx)).toBeUndefined();
      expect(wiring.getState().prepared).toBeDefined();

      const hot = fakeCtx({ branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
      const applied = await run(wiring, hot.ctx, branch);
      expect(applied).toEqual({
        entries: [
          expect.objectContaining({
            type: 'compaction',
            summary: ready.result.summary,
            firstKeptEntryId: ready.result.firstKeptEntryId,
          }),
        ],
      });
      expect(wiring.getState().prepared).toBeUndefined();
      expect(wiring.getState().lastAppliedTokens).toBe(expectedAfter);
      expect(hot.notified).toContainEqual({
        message: appliedNotice(THRESHOLD_TOKENS, expectedAfter),
        type: 'info',
      });
      expect(hot.notified.at(-1)?.message).toContain(
        `${grouped(THRESHOLD_TOKENS)} → ${grouped(expectedAfter)}`,
      );
      expect(hot.statuses.at(-1)).toBe(appliedNotice(THRESHOLD_TOKENS, expectedAfter));
      const statusEmpty = fakeCtx({ branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
      await wiring.onCommand('', statusEmpty.ctx);
      const statusNamed = fakeCtx({ branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
      await wiring.onCommand('status', statusNamed.ctx);
      expect(statusNamed.notified).toEqual(statusEmpty.notified);
      const statusTextValue = statusEmpty.notified[0]?.message ?? '';
      expect(statusTextValue).toContain('prepared: none');
      expect(statusTextValue).toContain(`lastApplied: ${grouped(expectedAfter)}`);
      expect(statusTextValue).toContain(statusApplied(THRESHOLD_TOKENS, expectedAfter));
      const unknown = fakeCtx({ branch, usage: contextUsageOf(THRESHOLD_TOKENS) });
      await wiring.onCommand('foo', unknown.ctx);
      expect(unknown.notified).toEqual([{ message: USAGE_TEXT, type: undefined }]);
    },
  );

  it('未準備の落ち着き前の境界 → 新しい準備を始めない', async () => {
    const { branch } = sessionWithTurns(3);
    let calls = 0;
    const compactFn: SummaryCtx['compactFn'] = async (preparation) => {
      calls += 1;
      return okResult(preparation);
    };
    const wiring = wiringWith({ compactFn });
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    expect(wiring.onBeforeSettle(lead.ctx)).toBeUndefined();
    await wiring.flush();
    expect(calls).toBe(0);
    expect(wiring.getState().status).toEqual({ kind: 'idle' });
    expect(lead.notified).toEqual([]);
  });

  it('設定ファイルがない場合と拡張側の設定がある場合 → 既定値と拡張側の値を使い分ける', async () => {
    const { branch } = sessionWithTurns(12);
    const bigWindow = 100_000;
    const leadUsage = contextUsageOf(
      Math.floor((THRESHOLD_RATIO - LEAD_RATIO / 2) * bigWindow),
      bigWindow,
    );
    const missing = wiringWith({ settingsDir: tempDir() });
    const missingCtx = fakeCtx({ branch, usage: leadUsage });
    await missing.onTurnEnd(missingCtx.ctx);
    await missing.flush();
    expect(missing.getState().prepared?.prepared.settings.keepRecentTokens).toBe(
      defaultSettings().keepRecentTokens,
    );
    const configured = wiringWith({
      settingsDir: settingsDirWith(
        settingsDocument({ keepRecentTokens: 5_000 }),
        'context-precompact.json',
      ),
    });
    const configuredCtx = fakeCtx({ branch, usage: leadUsage });
    await configured.onTurnEnd(configuredCtx.ctx);
    await configured.flush();
    expect(configured.getState().prepared?.prepared.settings.keepRecentTokens).toBe(5_000);
  });
});

describe('MCO.free-context-space の照合・失敗・切替', () => {
  it.each([
    {
      name: '適用時の使用量が分かる',
      usage: contextUsageOf(THRESHOLD_TOKENS),
      expectedBefore: THRESHOLD_TOKENS,
    },
    {
      name: '適用時の使用量が不明',
      usage: undefined,
      expectedBefore: LEAD_TOKENS,
    },
  ])('$name → 一致した準備だけを渡し同じ結果を再適用しない', async ({ usage, expectedBefore }) => {
    const { branch } = sessionWithTurns(3);
    const wiring = wiringWith();
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(lead.ctx);
    await wiring.flush();
    const ready = wiring.getState().prepared;
    if (ready === undefined) {
      throw new Error('準備が必要である');
    }
    const expectedAfter = expectedTokensAfter(
      branch,
      ready.result.firstKeptEntryId,
      ready.result.summary,
    );
    expect(ready.tokensBefore).toBe(LEAD_TOKENS);
    expect(ready.tokensAfter).toBe(expectedAfter);
    const hot = fakeCtx({ branch, usage });
    const event = compactEvent(ready.prepared, branch);
    const outcome = wiring.onSessionBeforeCompact(event, hot.ctx);
    expect(outcome?.compaction).toMatchObject({
      summary: ready.result.summary,
      firstKeptEntryId: ready.result.firstKeptEntryId,
      tokensBefore: expectedBefore,
    });
    expect(wiring.getState().prepared).toBeUndefined();
    expect(wiring.getState().lastAppliedTokens).toBe(expectedAfter);
    expect(hot.notified).toContainEqual({
      message: appliedNotice(expectedBefore, expectedAfter),
      type: 'info',
    });
    expect(hot.statuses.at(-1)).toBe(appliedNotice(expectedBefore, expectedAfter));
    expect(wiring.onSessionBeforeCompact(event, hot.ctx)).toBeUndefined();
  });

  it('準備時の leaf が branch から消える → 破棄とフォールバックを通知し次の境界でも使わない', async () => {
    const { branch } = sessionWithTurns(3);
    const wiring = wiringWith();
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(lead.ctx);
    await wiring.flush();
    expect(wiring.getState().prepared).toBeDefined();
    const staleBranch = branch.slice(0, -1);
    const stale = fakeCtx({ branch: staleBranch, usage: contextUsageOf(THRESHOLD_TOKENS) });
    expect(wiring.onBeforeSettle(stale.ctx)).toBeUndefined();
    expect(stale.notified).toContainEqual({ message: FALLBACK_NOTICE, type: 'warning' });
    expect(wiring.getState().prepared).toBeUndefined();
    const next = fakeCtx({ branch: staleBranch, usage: contextUsageOf(THRESHOLD_TOKENS) });
    expect(wiring.onBeforeSettle(next.ctx)).toBeUndefined();
  });

  it.each([
    {
      name: '前回の要約が一致しない',
      change: (prepared: PreparedCompaction): PreparedCompaction => ({
        ...prepared,
        previousSummary: 'other',
      }),
    },
    {
      name: 'ファイル操作が一致しない',
      change: (prepared: PreparedCompaction): PreparedCompaction => ({
        ...prepared,
        fileOps: { ...prepared.fileOps, read: new Set(['other.ts']) },
      }),
    },
  ])('$name → 不一致として破棄し次の境界でも再利用しない', async ({ change }) => {
    await expectCompareFallback(sessionWithTurns(3).branch, KEEP_RECENT_TOKENS, change);
  });

  it.each([
    {
      name: '保持位置が異なる',
      branch: () => sessionWithTurns(3).branch,
      keep: KEEP_RECENT_TOKENS,
      change: (prepared: PreparedCompaction): PreparedCompaction => ({
        ...prepared,
        firstKeptEntryId: 'other-kept',
      }),
    },
    {
      name: '要約対象の件数が同じで内容が異なる',
      branch: () => sessionWithTurns(4).branch,
      keep: KEEP_RECENT_TOKENS,
      change: (prepared: PreparedCompaction): PreparedCompaction => ({
        ...prepared,
        messagesToSummarize: changedFirstText(prepared.messagesToSummarize),
      }),
    },
    {
      name: '要約対象の件数が同じで順序が異なる',
      branch: () => sessionWithTurns(4).branch,
      keep: KEEP_RECENT_TOKENS,
      change: (prepared: PreparedCompaction): PreparedCompaction => ({
        ...prepared,
        messagesToSummarize: swappedFirstTwo(prepared.messagesToSummarize),
      }),
    },
    {
      name: 'ターン先頭の件数が同じで内容が異なる',
      branch: () => splitTurnBranch(),
      keep: 1,
      change: (prepared: PreparedCompaction): PreparedCompaction => ({
        ...prepared,
        turnPrefixMessages: changedFirstText(prepared.turnPrefixMessages),
      }),
    },
    {
      name: 'ターン先頭の件数が同じで順序が異なる',
      branch: () => splitTurnBranch(),
      keep: 1,
      change: (prepared: PreparedCompaction): PreparedCompaction => ({
        ...prepared,
        turnPrefixMessages: swappedFirstTwo(prepared.turnPrefixMessages),
      }),
    },
  ])('$name → 不一致を通知し準備を破棄して標準処理に任せる', async ({ branch, keep, change }) => {
    await expectCompareFallback(branch(), keep, change);
  });
});

describe('MCO.free-context-space の失敗', () => {
  it.each([
    {
      name: '認証が失敗する',
      expectedReason: 'no key',
      make: (branch: readonly SessionEntry[]) => ({
        wiring: wiringWith(),
        ctx: fakeCtx({
          branch,
          usage: contextUsageOf(LEAD_TOKENS),
          registry: registryFake({ ok: false, error: 'no key' }),
        }),
      }),
    },
    {
      name: 'モデルがない',
      expectedReason: NO_MODEL_REASON,
      make: (branch: readonly SessionEntry[]) => ({
        wiring: wiringWith(),
        ctx: fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS), model: undefined }),
      }),
    },
    {
      name: '要約の取得で例外が起きる',
      expectedReason: BOOM,
      make: (branch: readonly SessionEntry[]) => {
        let calls = 0;
        const compactFn: SummaryCtx['compactFn'] = async (preparation) => {
          calls += 1;
          if (calls === 1) {
            throw new Error(BOOM);
          }
          return okResult(preparation);
        };
        return {
          wiring: wiringWith({ compactFn }),
          ctx: fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) }),
        };
      },
    },
  ])(
    '$name → 失敗理由とフォールバックを通知し適用せず次回の準備は可能',
    async ({ expectedReason, make }) => {
      const { branch } = sessionWithTurns(3);
      const { wiring, ctx: failing } = make(branch);
      await wiring.onTurnEnd(failing.ctx);
      await wiring.flush();
      expect(wiring.getState().prepared).toBeUndefined();
      expect(wiring.getState().lastAppliedTokens).toBeUndefined();
      expect(wiring.getState().status).toEqual({ kind: 'failed', reason: expectedReason });
      expect(failing.notified).toEqual([
        { message: PREPARING_NOTICE, type: 'info' },
        { message: failureNotice(expectedReason), type: 'warning' },
      ]);
      expect(failing.statuses.at(-1)).toBe('precompact: failed');
      const status = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onCommand('status', status.ctx);
      const text = status.notified[0]?.message ?? '';
      expect(text).toContain(`status: failed (${expectedReason})`);
      expect(text).toContain('lastApplied: none');
      const retry = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onTurnEnd(retry.ctx);
      await wiring.flush();
      expect(wiring.getState().prepared).toBeDefined();
      expect(wiring.getState().status.kind).toBe('ready');
    },
  );
});

describe('MCO.free-context-space のセッション切替と期限', () => {
  it('準備中にセッションを切り替える → 古い結果を持ち込まず遅い終了が新しい準備を壊さない', async () => {
    const { branch } = sessionWithTurns(3);
    const releases: (() => void)[] = [];
    const compactFn: SummaryCtx['compactFn'] = async (preparation) => {
      await new Promise<void>((resolve) => {
        releases.push(resolve);
      });
      return okResult(preparation);
    };
    const wiring = wiringWith({ compactFn });
    const first = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS), sessionId: 'sess-1' });
    await wiring.onTurnEnd(first.ctx);
    await vi.waitFor(() => {
      expect(releases).toHaveLength(1);
    });
    expect(wiring.getState().status).toEqual({ kind: 'preparing' });
    const second = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS), sessionId: 'sess-2' });
    wiring.onSessionStart(second.ctx);
    expect(wiring.getState()).toMatchObject({
      running: false,
      prepared: undefined,
      lastAppliedTokens: undefined,
      status: { kind: 'idle' },
    });
    expect(second.statuses.at(-1)).toBeUndefined();
    await wiring.onTurnEnd(second.ctx);
    await vi.waitFor(() => {
      expect(releases).toHaveLength(2);
    });
    expect(wiring.getState().running).toBe(true);
    expect(wiring.getState().status).toEqual({ kind: 'preparing' });
    releases[0]?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(wiring.getState().running).toBe(true);
    expect(wiring.getState().status).toEqual({ kind: 'preparing' });
    expect(wiring.getState().prepared).toBeUndefined();
    expect(first.notified).toEqual([{ message: PREPARING_NOTICE, type: 'info' }]);
    expect(second.notified).toEqual([{ message: PREPARING_NOTICE, type: 'info' }]);
    releases[1]?.();
    await wiring.flush();
    expect(wiring.getState().prepared).toBeDefined();
    expect(second.notified).toHaveLength(2);
    expect(second.notified[1]?.message).toContain('precompact: ready');
  });

  it('中断に応じない要約が 5 分の期限後に成功 → 準備済みにならず次の境界でも適用しない', async () => {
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

  it('期限内に手動準備が完了し開始から 5 分後に次の境界 → 準備済みの要約を失効させず適用する', async () => {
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

describe('MCO.start-compaction-prep の手動準備', () => {
  it('しきい値未満で手動準備を開始する → 完了を待たずに返り準備完了を通知する', async () => {
    const { branch } = sessionWithTurns(3);
    const { compactFn, calls, release } = deferredCompact();
    const wiring = wiringWith({ compactFn });
    const ctx = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('now', ctx.ctx);
    expect(calls()).toBe(1);
    expect(wiring.getState().running).toBe(true);
    expect(wiring.getState().status).toEqual({ kind: 'preparing' });
    expect(ctx.notified).toEqual([{ message: PREPARING_NOTICE, type: 'info' }]);
    expect(ctx.statuses.at(-1)).toBe(PREPARING_NOTICE);
    const preparingStatus = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('status', preparingStatus.ctx);
    const preparingText = preparingStatus.notified[0]?.message ?? '';
    expect(preparingText).toContain('prepared: none');
    expect(preparingText).toContain('running: yes');
    expect(preparingText).toContain('lastApplied: none');
    expect(preparingText).toContain('status: preparing');
    release();
    await wiring.flush();
    const ready = wiring.getState().prepared;
    if (ready === undefined) {
      throw new Error('準備が必要である');
    }
    const expectedAfter = expectedTokensAfter(
      branch,
      ready.result.firstKeptEntryId,
      ready.result.summary,
    );
    expect(ready.tokensBefore).toBe(LEAD_TOKENS);
    expect(ready.tokensAfter).toBe(expectedAfter);
    expect(ctx.notified).toEqual([
      { message: PREPARING_NOTICE, type: 'info' },
      {
        message: readyNotice(LEAD_TOKENS, expectedAfter),
        type: 'info',
      },
    ]);
    expect(ctx.statuses.at(-1)).toBe(readyNotice(LEAD_TOKENS, expectedAfter));
  });

  it.each([
    {
      name: 'turn_end・使用量が分かる',
      entry: TURN_END,
      usage: contextUsageOf(7000),
      expectedBefore: 7000,
    },
    {
      name: 'agent_before_settle・使用量が分かる',
      entry: BEFORE_SETTLE,
      usage: contextUsageOf(7000),
      expectedBefore: 7000,
    },
    {
      name: 'turn_end・使用量が不明',
      entry: TURN_END,
      usage: undefined,
      expectedBefore: LEAD_TOKENS,
    },
    {
      name: 'agent_before_settle・使用量が不明',
      entry: BEFORE_SETTLE,
      usage: undefined,
      expectedBefore: LEAD_TOKENS,
    },
  ])('$name → 1 件だけ返し一度だけ適用する', async ({ entry, usage, expectedBefore }) => {
    const setup = await nowSetup();
    const expectedAfter = expectedTokensAfter(
      setup.branch,
      setup.ready.result.firstKeptEntryId,
      setup.ready.result.summary,
    );
    expect(setup.ready.tokensBefore).toBe(LEAD_TOKENS);
    expect(setup.ready.tokensAfter).toBe(expectedAfter);
    const ctx = fakeCtx({ branch: setup.branch, usage });
    const applied = await entry.run(setup.wiring, ctx.ctx, setup.branch);
    expect(applied).toEqual({
      entries: [
        expect.objectContaining({
          type: 'compaction',
          summary: setup.ready.result.summary,
          firstKeptEntryId: setup.ready.result.firstKeptEntryId,
        }),
      ],
    });
    expect(setup.wiring.getState().prepared).toBeUndefined();
    expect(setup.wiring.getState().lastAppliedTokens).toBe(expectedAfter);
    expect(setup.wiring.getState().status).toEqual({
      kind: 'applied',
      before: expectedBefore,
      after: expectedAfter,
    });
    expect(ctx.notified).toContainEqual({
      message: appliedNotice(expectedBefore, expectedAfter),
      type: 'info',
    });
    const again = fakeCtx({ branch: setup.branch, usage });
    expect(await entry.run(setup.wiring, again.ctx, setup.branch)).toBeUndefined();
    const status = fakeCtx({ branch: setup.branch, usage });
    await setup.wiring.onCommand('', status.ctx);
    const text = status.notified[0]?.message ?? '';
    expect(text).toContain('prepared: none');
    expect(text).toContain(`lastApplied: ${grouped(expectedAfter)}`);
    expect(text).toContain(statusApplied(expectedBefore, expectedAfter));
  });

  it('手動準備が失敗した後の自動準備 → しきい値未満の境界で強制適用しない', async () => {
    let calls = 0;
    const compactFn: SummaryCtx['compactFn'] = async (preparation) => {
      calls += 1;
      if (calls === 1) {
        throw new Error(BOOM);
      }
      return okResult(preparation);
    };
    const { branch } = sessionWithTurns(3);
    const wiring = wiringWith({ compactFn });
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('now', lead.ctx);
    await wiring.flush();
    expect(wiring.getState().status).toEqual({ kind: 'failed', reason: BOOM });
    const auto = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(auto.ctx);
    await wiring.flush();
    expect(wiring.getState().prepared).toBeDefined();
    expect(wiring.getState().status.kind).toBe('ready');
    const cold = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    expect(await wiring.onTurnEnd(cold.ctx)).toBeUndefined();
    expect(wiring.getState().prepared).toBeDefined();
  });

  it('自動準備の実行中に手動準備を開始する → running と知らせ二重起動せず次の境界で適用する', async () => {
    const { branch } = sessionWithTurns(3);
    const { compactFn, calls, release } = deferredCompact();
    const wiring = wiringWith({ compactFn });
    const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onTurnEnd(lead.ctx);
    await vi.waitFor(() => {
      expect(calls()).toBe(1);
    });
    const busy = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    await wiring.onCommand('now', busy.ctx);
    expect(busy.notified).toEqual([{ message: NOTICE_RUNNING, type: 'info' }]);
    expect(calls()).toBe(1);
    expect(wiring.getState().running).toBe(true);
    expect(wiring.getState().status).toEqual({ kind: 'preparing' });
    release();
    await wiring.flush();
    expect(wiring.getState().prepared).toBeDefined();
    const cold = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
    expect((await wiring.onTurnEnd(cold.ctx))?.entries).toHaveLength(1);
  });

  it.each([
    {
      name: '拡張が無効',
      make: () => ({
        wiring: wiringWith({
          settingsDir: settingsDirWith(
            settingsDocument({ enabled: false }),
            'context-precompact.json',
          ),
        }),
        branch: sessionWithTurns(3).branch,
        expected: NOTICE_OFF,
      }),
    },
    {
      name: 'Pi が無効',
      make: () => ({
        wiring: wiringWith({ piEnabled: false }),
        branch: sessionWithTurns(3).branch,
        expected: NOTICE_OFF,
      }),
    },
    {
      name: '要約対象がない',
      make: () => {
        const { session, branch: turns } = sessionWithTurns(3);
        return {
          wiring: wiringWith(),
          branch: [...turns, session.compaction('summary')],
          expected: NOTICE_NOTHING,
        };
      },
    },
  ])(
    '$name の状態で手動準備を開始する → 準備開始に続けて理由を通知し要約しない',
    async ({ make }) => {
      const { wiring, branch, expected } = make();
      const ctx = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onCommand('now', ctx.ctx);
      await wiring.flush();
      expect(ctx.notified).toEqual([
        { message: PREPARING_NOTICE, type: 'info' },
        { message: expected, type: 'info' },
      ]);
      expect(wiring.getState().running).toBe(false);
      expect(wiring.getState().prepared).toBeUndefined();
      expect(wiring.getState().status).toEqual({ kind: 'idle' });
    },
  );
});

describe('MCO.toggle-compaction-prep の設定切替', () => {
  it('設定ファイルが欠落した状態で off → on → 有効フラグだけの設定を新規作成する', async () => {
    const dir = tempDir();
    const wiring = wiringWith({ settingsDir: dir });
    const file = join(dir, 'context-precompact.json');
    const off = fakeCtx({ branch: [], usage: undefined });
    await wiring.onCommand('off', off.ctx);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ enabled: false });
    expect(off.notified).toEqual([{ message: NOTICE_OFF, type: undefined }]);
    const on = fakeCtx({ branch: [], usage: undefined });
    await wiring.onCommand('on', on.ctx);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ enabled: true });
    expect(on.notified).toEqual([{ message: NOTICE_ON, type: undefined }]);
  });

  it('拡張側の設定だけを更新し Pi が有効な場合だけ準備を再開する', async () => {
    const extensionRoot = tempDir();
    const extensionConfigDir = configDirOf(
      join(extensionRoot, '.pi', 'extensions', 'context-precompact'),
    );
    mkdirSync(extensionConfigDir, { recursive: true });
    const extensionFile = join(extensionConfigDir, 'context-precompact.json');
    writeFileSync(
      extensionFile,
      JSON.stringify(
        settingsDocument({ enabled: false, keepRecentTokens: 3000, thresholdRatio: 0.75 }),
      ),
    );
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
      const cmd = fakeCtx({ branch: [], usage: undefined });
      await wiring.onCommand('on', cmd.ctx);
      expect(cmd.notified).toEqual([{ message: NOTICE_ON, type: undefined }]);
      expect(JSON.parse(readFileSync(extensionFile, 'utf8'))).toEqual({
        enabled: true,
        keepRecentTokens: 3000,
        thresholdRatio: 0.75,
      });
      expect(readFileSync(workFile, 'utf8')).toBe(workBefore);
      const { branch } = sessionWithTurns(3);
      const piOff = wiringWith({ settingsDir: extensionConfigDir, piEnabled: false });
      const leadOff = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await piOff.onTurnEnd(leadOff.ctx);
      await piOff.flush();
      expect(piOff.getState().prepared).toBeUndefined();
      expect(piOff.getState().status).toEqual({ kind: 'idle' });
      const piOn = wiringWith({ settingsDir: extensionConfigDir, piEnabled: true });
      const leadOn = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await piOn.onTurnEnd(leadOn.ctx);
      await piOn.flush();
      expect(piOn.getState().prepared).toBeDefined();
    } finally {
      cwd.mockRestore();
    }
  });

  it.each([
    {
      name: '未知のキーがある',
      document: { ...settingsDocument(), unknownKey: true },
      reasonPart: 'unknownKey',
    },
    {
      name: '比率が百分率の数値で書かれている',
      document: settingsDocument({ thresholdRatio: 80 }),
      reasonPart: 'thresholdRatio',
    },
  ])(
    '$name → 自動処理では一度だけ警告し切り替えでも上書きせず修復後に再開する',
    async ({ document, reasonPart }) => {
      const dir = settingsDirWith(document, 'context-precompact.json');
      const file = join(dir, 'context-precompact.json');
      const before = readFileSync(file, 'utf8');
      const wiring = wiringWith({ settingsDir: dir });
      const { branch } = sessionWithTurns(3);
      const first = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onTurnEnd(first.ctx);
      await wiring.flush();
      expect(first.notified).toHaveLength(1);
      expect(first.notified[0]?.type).toBe('warning');
      expect(first.notified[0]?.message).toContain('settings broken');
      expect(first.notified[0]?.message).toContain(reasonPart);
      const second = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onTurnEnd(second.ctx);
      expect(second.notified).toEqual([]);
      const off = fakeCtx({ branch, usage: undefined });
      await wiring.onCommand('off', off.ctx);
      expect(off.notified).toHaveLength(1);
      expect(off.notified[0]?.type).toBe('warning');
      expect(off.notified[0]?.message).toContain(reasonPart);
      expect(readFileSync(file, 'utf8')).toBe(before);
      const on = fakeCtx({ branch, usage: undefined });
      await wiring.onCommand('on', on.ctx);
      expect(on.notified).toHaveLength(1);
      expect(on.notified[0]?.type).toBe('warning');
      expect(on.notified[0]?.message).toContain(reasonPart);
      expect(readFileSync(file, 'utf8')).toBe(before);
      const stopped = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onTurnEnd(stopped.ctx);
      await wiring.flush();
      expect(stopped.notified).toEqual([]);
      expect(wiring.getState().prepared).toBeUndefined();
      writeFileSync(file, JSON.stringify(settingsDocument()));
      const repaired = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
      await wiring.onTurnEnd(repaired.ctx);
      await wiring.flush();
      expect(wiring.getState().prepared).toBeDefined();
      expect(wiring.getState().status.kind).toBe('ready');
    },
  );

  it('設定の書き込みに失敗する状態で切り替える → 成功を通知せず失敗を伝える', async () => {
    const dir = settingsDirWith(settingsDocument(), 'context-precompact.json');
    const file = join(dir, 'context-precompact.json');
    const before = readFileSync(file, 'utf8');
    chmodSync(file, 0o444);
    try {
      const wiring = wiringWith({ settingsDir: dir });
      const ctx = fakeCtx({ branch: [], usage: undefined });
      await wiring.onCommand('off', ctx.ctx);
      expect(ctx.notified).toHaveLength(1);
      expect(ctx.notified[0]?.type).toBe('warning');
      expect(ctx.notified[0]?.message).toContain('could not write');
      expect(ctx.notified.some((item) => item.message === NOTICE_OFF)).toBe(false);
      expect(readFileSync(file, 'utf8')).toBe(before);
    } finally {
      chmodSync(file, 0o644);
    }
  });
});

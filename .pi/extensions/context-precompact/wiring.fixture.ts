import type {
  ContextUsage,
  ExtensionContext,
  SessionBeforeCompactEvent,
  SessionEntry,
} from '@earendil-works/pi-coding-agent';
import { settingsDirWith } from '../../test-support/settings.fixture.ts';
import { llmUsage } from './llm-usage.fixture.ts';
import { modelFake } from './model.fixture.ts';
import { createPrecompactWiring, type PiPort, type PrecompactCtx } from './index.ts';
import { prepareFromProjection } from './prepare/copied.ts';
import type { PreparedCompaction, PreparedMessage } from './prepare/types.ts';
import { projectEntries, registryFake } from './prepared.fixture.ts';
import { RESERVE_TOKENS } from './settings/constants.ts';
import { defaultSettings, type Settings } from './settings/schema.ts';
import { sessionWithTurns } from './session-entries.fixture.ts';

export const CONTEXT_WINDOW = 10_000;
export const THRESHOLD_RATIO = defaultSettings().thresholdRatio;
export const THRESHOLD_TOKENS = Math.floor(THRESHOLD_RATIO * CONTEXT_WINDOW);
export const LEAD_TOKENS = Math.floor((THRESHOLD_RATIO - 0.025) * CONTEXT_WINDOW);
export const KEEP_RECENT_TOKENS = 1_500;
export const SESSION_ID = 'sess-1';
export const BOOM = 'boom';

export type Wiring = ReturnType<typeof createPrecompactWiring>;

export function settingsDocument(overrides: Partial<Settings> = {}): Record<string, unknown> {
  return { keepRecentTokens: KEEP_RECENT_TOKENS, thresholdRatio: THRESHOLD_RATIO, ...overrides };
}

export function contextUsageOf(
  tokens: number | null,
  contextWindow = CONTEXT_WINDOW,
): ContextUsage {
  return { tokens, contextWindow, percent: null };
}

export interface CtxSetup {
  readonly ctx: PrecompactCtx;
  readonly notified: { readonly message: string; readonly type: string | undefined }[];
  readonly statuses: (string | undefined)[];
}

export function fakeCtx(options: {
  readonly branch: readonly SessionEntry[];
  readonly sessionId?: string;
  readonly usage?: ContextUsage | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly model?: ExtensionContext['model'];
  readonly registry?: PrecompactCtx['modelRegistry'];
  readonly throws?: 'projection' | 'branch' | 'usage';
  readonly notifyThrows?: boolean;
}): CtxSetup {
  const notified: { message: string; type: string | undefined }[] = [];
  const statuses: (string | undefined)[] = [];
  const sessionId = options.sessionId ?? SESSION_ID;
  const branch = options.branch;
  const manager: PrecompactCtx['sessionManager'] = {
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
    getSessionId: () => sessionId,
  };
  const ctx: PrecompactCtx = {
    sessionManager: manager,
    model: 'model' in options ? options.model : modelFake(CONTEXT_WINDOW),
    modelRegistry: options.registry ?? registryFake(),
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

export function fakePi(piEnabled = true): PiPort {
  const impl = { getSettings: () => ({ compaction: { enabled: piEnabled } }) };
  // Reason: PiPort の偽物は getSettings だけを実装する。on と registerCommand は配線が呼ばない
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return impl as unknown as PiPort;
}

export function okResult(
  preparation: Parameters<
    NonNullable<Parameters<typeof createPrecompactWiring>[1]['compactFn']>
  >[0],
): Awaited<ReturnType<NonNullable<Parameters<typeof createPrecompactWiring>[1]['compactFn']>>> {
  return {
    summary: 's'.repeat(400),
    firstKeptEntryId: preparation.firstKeptEntryId,
    tokensBefore: LEAD_TOKENS,
    usage: llmUsage(),
    details: { readFiles: [], modifiedFiles: [] },
  };
}

export function compactOk(): NonNullable<
  Parameters<typeof createPrecompactWiring>[1]['compactFn']
> {
  return async (preparation) => okResult(preparation);
}

export function wiringWith(
  options: {
    readonly settingsDir?: string;
    readonly compactFn?: Parameters<typeof createPrecompactWiring>[1]['compactFn'];
    readonly piEnabled?: boolean;
    readonly now?: () => number;
  } = {},
): Wiring {
  return createPrecompactWiring(fakePi(options.piEnabled ?? true), {
    settingsDir:
      options.settingsDir ?? settingsDirWith(settingsDocument(), 'context-precompact.json'),
    now: options.now ?? (() => 0),
    compactFn: options.compactFn ?? compactOk(),
  });
}

export function matchingPreparation(
  branch: readonly SessionEntry[],
  keepRecentTokens = KEEP_RECENT_TOKENS,
): PreparedCompaction {
  const theirs = prepareFromProjection({
    projectedEntries: projectEntries(branch),
    pathEntries: branch,
    settings: { enabled: true, reserveTokens: RESERVE_TOKENS, keepRecentTokens },
    tokensBefore: LEAD_TOKENS,
  });
  if (theirs === undefined) {
    throw new Error('expected preparation must exist');
  }
  return theirs;
}

/** 本文だけを差し替えた先頭メッセージを含む列を返す */
export function changedFirstText(messages: readonly PreparedMessage[]): readonly PreparedMessage[] {
  const [first, ...rest] = messages;
  if (first === undefined || (first.role !== 'user' && first.role !== 'assistant')) {
    throw new Error('a user or assistant message must exist');
  }
  return [{ ...first, content: [{ type: 'text', text: 'different' }] }, ...rest];
}

/** 先頭と 2 番目のメッセージの順序を入れ替える */
export function swappedFirstTwo(messages: readonly PreparedMessage[]): readonly PreparedMessage[] {
  const [first, second, ...rest] = messages;
  if (first === undefined || second === undefined) {
    throw new Error('two messages must exist');
  }
  return [second, first, ...rest];
}

/** ターン先頭のメッセージが複数ある分割ターンの branch を返す */
export function splitTurnBranch(): readonly SessionEntry[] {
  const session = sessionWithTurns(0).session;
  return [
    session.user('u'.repeat(4000)),
    session.toolCall('read', 'a'.repeat(4000)),
    session.toolCall('read', 'b'.repeat(4000)),
  ];
}

export function compactEvent(
  preparation: PreparedCompaction,
  branch: readonly SessionEntry[],
): SessionBeforeCompactEvent {
  return {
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
}

export function deferredCompact(): {
  readonly compactFn: NonNullable<Parameters<typeof createPrecompactWiring>[1]['compactFn']>;
  readonly calls: () => number;
  readonly release: () => void;
} {
  let mark: (() => void) | undefined;
  let calls = 0;
  const gate = new Promise<void>((resolve) => {
    mark = resolve;
  });
  const compactFn: NonNullable<Parameters<typeof createPrecompactWiring>[1]['compactFn']> = async (
    preparation,
  ) => {
    calls += 1;
    await gate;
    return okResult(preparation);
  };
  return {
    compactFn,
    calls: () => calls,
    release: () => {
      mark?.();
    },
  };
}

export interface NowSetup {
  readonly branch: readonly SessionEntry[];
  readonly wiring: Wiring;
  readonly dir: string;
  readonly ready: NonNullable<ReturnType<Wiring['getState']>['prepared']>;
}

export async function nowSetup(
  compactFn?: Parameters<typeof createPrecompactWiring>[1]['compactFn'],
): Promise<NowSetup> {
  const { branch } = sessionWithTurns(3);
  const dir = settingsDirWith(settingsDocument(), 'context-precompact.json');
  const wiring = createPrecompactWiring(fakePi(), {
    settingsDir: dir,
    now: () => 0,
    compactFn: compactFn ?? compactOk(),
  });
  const lead = fakeCtx({ branch, usage: contextUsageOf(LEAD_TOKENS) });
  await wiring.onCommand('now', lead.ctx);
  await wiring.flush();
  const ready = wiring.getState().prepared;
  if (ready === undefined) {
    throw new Error('prepared must be ready');
  }
  return { branch, wiring, dir, ready };
}

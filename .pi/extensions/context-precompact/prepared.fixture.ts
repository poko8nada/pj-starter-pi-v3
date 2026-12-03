/**
 * context-precompact のテストが使う準備の前提である。
 *
 * 準備と認証の窓口とモデルの偽物を作り、セッションの entry を projection の形にする。同じものを作らない。
 * 実行しても外へ出ない。ファイルだけ読まれても何も走らない。テストの外で読み込んでも hang はしない。
 */
import {
  sessionEntryToContextMessages,
  type ExtensionContext,
  type SessionEntry,
} from '@earendil-works/pi-coding-agent';
import type { PreparedCompaction, ProjectedEntry } from './prepare/types.ts';
import type { RegistryPort } from './run/ports.ts';
import { RESERVE_TOKENS } from './settings/constants.ts';

/** 準備を作る。既定と違う値だけ `overrides` で渡す。 */
export function preparedCompaction(
  overrides: Partial<PreparedCompaction> = {},
): PreparedCompaction {
  return {
    firstKeptEntryId: 'kept-1',
    messagesToSummarize: [],
    turnPrefixMessages: [],
    isSplitTurn: false,
    tokensBefore: 100,
    previousSummary: undefined,
    fileOps: { read: new Set(), written: new Set(), edited: new Set() },
    settings: { enabled: true, reserveTokens: RESERVE_TOKENS, keepRecentTokens: 2000 },
    ...overrides,
  };
}

/** entry を projection の形にする。 */
export function projectEntries(entries: readonly SessionEntry[]): ProjectedEntry[] {
  return entries.map((sourceEntry) => ({
    sourceEntry,
    messages: [...sessionEntryToContextMessages(sourceEntry)] as ProjectedEntry['messages'],
  }));
}

/** モデルの偽物を作る。 */
export function modelFake(contextWindow = 200_000): ExtensionContext['model'] {
  const model = { provider: 'test', id: 'm1', maxTokens: 8000, contextWindow };
  // Reason: compact が本物の Model を要求するためポートを狭められず、テストは使う欄だけを持つ偽物を渡す
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return model as unknown as ExtensionContext['model'];
}

/** 認証の偽物を作る。 */
export function registryFake(
  auth: Awaited<ReturnType<ExtensionContext['modelRegistry']['getApiKeyAndHeaders']>> = {
    ok: true,
    apiKey: 'k',
    headers: {},
    env: {},
  },
): RegistryPort {
  const registry = { getApiKeyAndHeaders: async () => auth };
  return registry;
}

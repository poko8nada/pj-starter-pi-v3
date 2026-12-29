/**
 * テストが使う Pi の `SessionEntry` のファクトリ。テストの前提データを 1 箇所にまとめる。
 *
 * 1 ターンの user と assistant、ツール呼び出し、compaction の entry を作る。
 * context-precompact のテストが読む。
 *
 * 実行しても外へ出ない。ファイルだけ読まれても何も走らない。テストの外で読み込んでも hang はしない。
 */
import type { SessionEntry } from '@earendil-works/pi-coding-agent';
import { llmUsage } from './llm-usage.fixture.ts';

/** 1 メッセージの本文。約 1000 トークンになる長さ */
const TURN_TEXT = 'x'.repeat(4_000);

export interface CompactionOptions {
  readonly fromHook?: boolean;
  readonly firstKeptEntryId?: string;
  readonly details?: unknown;
}

export interface SessionFixture {
  readonly user: (text: string) => SessionEntry;
  readonly assistant: (text: string) => SessionEntry;
  readonly toolCall: (name: string, path: string) => SessionEntry;
  readonly compaction: (summary: string, options?: CompactionOptions) => SessionEntry;
  readonly turns: (count: number) => SessionEntry[];
}

interface Ids {
  readonly id: string;
  readonly parentId: string | null;
}

function userEntry(ids: Ids, at: number, text: string): SessionEntry {
  return {
    type: 'message',
    id: ids.id,
    parentId: ids.parentId,
    timestamp: new Date(at).toISOString(),
    message: { role: 'user', content: [{ type: 'text', text }], timestamp: at },
  };
}

function assistantEntry(ids: Ids, at: number, text: string): SessionEntry {
  return {
    type: 'message',
    id: ids.id,
    parentId: ids.parentId,
    timestamp: new Date(at).toISOString(),
    message: {
      role: 'assistant',
      content: [{ type: 'text', text }],
      api: 'openai-completions',
      provider: 'test',
      model: 'test-model',
      usage: llmUsage(),
      stopReason: 'stop',
      timestamp: at,
    },
  };
}

function toolCallEntry(ids: Ids, at: number, name: string, path: string): SessionEntry {
  return {
    type: 'message',
    id: ids.id,
    parentId: ids.parentId,
    timestamp: new Date(at).toISOString(),
    message: {
      role: 'assistant',
      content: [{ type: 'toolCall', id: `call-${at}`, name, arguments: { path } }],
      api: 'openai-completions',
      provider: 'test',
      model: 'test-model',
      usage: llmUsage(),
      stopReason: 'stop',
      timestamp: at,
    },
  };
}

function compactionEntry(
  ids: Ids,
  at: number,
  summary: string,
  options: CompactionOptions & { readonly firstKeptEntryId: string },
): SessionEntry {
  return {
    type: 'compaction',
    id: ids.id,
    parentId: ids.parentId,
    timestamp: new Date(at).toISOString(),
    summary,
    firstKeptEntryId: options.firstKeptEntryId,
    tokensBefore: 100,
    details: options.details,
    ...(options.fromHook === undefined ? {} : { fromHook: options.fromHook }),
  };
}

/** entry を作るファクトリ。id は作った順の連番である。 */
export function createSessionFixture(): SessionFixture {
  let seq = 0;
  let latest = '';

  function nextIds(): Ids {
    seq += 1;
    const id = `f${seq}`;
    const parentId = seq > 1 ? `f${seq - 1}` : null;
    latest = id;
    return { id, parentId };
  }

  const user = (text: string): SessionEntry => userEntry(nextIds(), seq, text);
  const assistant = (text: string): SessionEntry => assistantEntry(nextIds(), seq, text);
  const toolCall = (name: string, path: string): SessionEntry =>
    toolCallEntry(nextIds(), seq, name, path);
  const compaction = (summary: string, options: CompactionOptions = {}): SessionEntry => {
    const firstKeptEntryId = options.firstKeptEntryId ?? latest;
    return compactionEntry(nextIds(), seq, summary, {
      ...options,
      firstKeptEntryId,
    });
  };
  return {
    user,
    assistant,
    toolCall,
    compaction,
    turns: (count) => {
      const entries: SessionEntry[] = [];
      for (let turn = 0; turn < count; turn++) {
        entries.push(user(TURN_TEXT), assistant(TURN_TEXT));
      }
      return entries;
    },
  };
}

const DEFAULT_TURNS = 3;

/** セッションと branch を作る。既定は `DEFAULT_TURNS` ターン分。 */
export function sessionWithTurns(count = DEFAULT_TURNS): {
  readonly session: SessionFixture;
  readonly branch: readonly SessionEntry[];
} {
  const session = createSessionFixture();
  const branch = session.turns(count);
  return { session, branch };
}

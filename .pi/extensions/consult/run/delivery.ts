/**
 * consult の delivery — 完了の報告を記録から読み、渡した完了は記録に残す。
 *
 * 完了は必ず記録の 1 行（`notice` に本文）になる。セッションは記録を読み直し、
 * まだ渡していない完了を `pi.sendMessage` で渡す。渡した完了は、記録に 1 行足す。
 * 一覧（`delivered.json`）は、直す前に書かれた `notice` 行のためだけに読む。
 * 新しく渡した完了は、`delivered` の行として記録する。
 *
 * 一覧の形は `{ <session>: { ended: <最後に渡した通知の終わりの時刻（ms）> } }`。
 * ない・壊れているときは空として扱う。その場合、まだ渡していない完了がすべて対象になる
 * （失うより、2 回渡す方を選ぶ）。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  appendRun,
  deliveredKeys,
  isWaiting,
  readRuns,
  type ReadScope,
  type RunRecord,
} from './log.ts';
import type { Place } from './place.ts';

/** session ごとに、最後に渡した通知の終わりの時刻を持つ。直す前に書かれた行のためだけに使う */
export interface Cursor {
  readonly ended: number;
}

/** 一覧のファイルである。保存場所の直下（日に割らない） */
export const CURSOR_FILE = 'delivered.json';

/** 一覧の中身である。session id から欄を引く */
type CursorIndex = Record<string, Cursor>;

/** 素の object を、欄だけを持つ枠として見る（`log.ts` の `asFields` と同じ形） */
function asFields(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null ? { ...raw } : {};
}

/**
 * 一覧を読む。ない・壊れている（JSON でない・形が違う）ときは空にする。
 *
 * 空にすると、まだ渡していない完了がすべて対象になる（失うより、2 回渡す方を選ぶ）。
 */
function readIndex(place: Place): CursorIndex {
  let text: string;
  try {
    text = readFileSync(join(place.dir, CURSOR_FILE), 'utf8');
  } catch {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  const index: CursorIndex = {};
  for (const [session, value] of Object.entries(asFields(parsed))) {
    const ended = asFields(value).ended;
    if (typeof ended === 'number') {
      index[session] = { ended };
    }
  }
  return index;
}

/** 一覧を書く。保存場所がなければ作る */
function writeIndex(place: Place, index: CursorIndex): void {
  mkdirSync(place.dir, { recursive: true });
  writeFileSync(join(place.dir, CURSOR_FILE), JSON.stringify(index));
}

/** その session が最後に渡した時刻を表す。欄がなければ undefined（未読は全部） */
export function readCursor(place: Place, session: string): Cursor | undefined {
  return readIndex(place)[session];
}

/**
 * 古い欄を消す。`ended` が `at` から `keepDays` 日より前の session の欄を落とす。
 *
 * 残す側（ちょうど `keepDays` 日前）は消さない。一覧に欄が残っていても、記録が範囲の外に行けば
 * 未読にはならないので、これは保存場所を小さく保つ掃除でしかない。
 */
export function pruneCursors(place: Place, at: Date, keepDays: number): void {
  const index = readIndex(place);
  const threshold = at.getTime() - keepDays * 24 * 60 * 60 * 1000;
  let changed = false;
  for (const [session, cursor] of Object.entries(index)) {
    if (cursor.ended < threshold) {
      delete index[session];
      changed = true;
    }
  }
  if (changed) {
    writeIndex(place, index);
  }
}

/**
 * まだ渡していない完了を、古い順に返す。
 *
 * 対象は、`notice` を持つ終わりの行のうち、まだ渡していないものだけ。
 * 古い一覧の `ended` 以下は、渡したものとして扱う（直す前に書かれた `notice` 行のため）。
 * 新しく渡した完了は、`delivered` の行で見る。
 */
export function pendingReports(
  place: Place,
  scope: ReadScope & { readonly session: string },
): RunRecord[] {
  const cursor = readCursor(place, scope.session);
  const records = readRuns(place, scope);
  const delivered = deliveredKeys(records);
  return records.filter((record) => {
    if (!isWaiting(record, delivered)) {
      return false;
    }
    if (cursor !== undefined && (record.ended ?? Number.POSITIVE_INFINITY) <= cursor.ended) {
      return false;
    }
    return true;
  });
}

/**
 * 渡した完了を、記録に 1 行足す。
 *
 * 同じ走行（`session` と `subagent` と `started`）の行として読めるよう、走行を指す 3 つを写し、
 * `delivered` に時刻を入れる。その日の file に書く。
 */
export function appendDelivered(place: Place, record: RunRecord, at: Date): void {
  appendRun(
    place,
    {
      session: record.session,
      subagent: record.subagent,
      role: record.role,
      pid: record.pid,
      started: record.started,
      delivered: at.getTime(),
    },
    at,
  );
}

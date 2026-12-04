/**
 * consult の実行記録。
 *
 * 1 回のサブエージェントの起動を 1 行の JSON として保存場所（`Place`）の日ごとのファイルに足す。
 * メインエージェントのセッションが reload で差し替わっても、新しいインスタンスはこれを読めば
 * 前のサブエージェントを思い出せる。保存場所はリポジトリから決まる固定の場所なので、記憶を持たない。
 *
 * 追記は 1 行単位。途中で落ちても、その前の行は残る。読む側は壊れた行を飛ばす。
 * 読む範囲は今日と昨日の 2 ファイル（`RECORD_DAYS`）。掃除は 30 日より古いものを消す。
 */

import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import type { SubagentState } from './run.ts';
import { dayFile, windowFiles, type Place } from './place.ts';
import { checkPid, type Liveness, type PsRun } from './proc.ts';

/** 読む範囲の日数（今日と昨日） */
export const RECORD_DAYS = 2;

/** 残す日数。起動の掃除がこれより古いファイルを消す */
export const KEEP_DAYS = 30;

/** サブエージェント 1 体の 1 回の記録。終わりの欄は、走っている間はない */
export interface RunRecord {
  /** pi のセッション id。照合に使うだけ（人が読むものではない） */
  readonly session: string;
  /** メインエージェントが振った id（`consult-1` など） */
  readonly subagent: string;
  readonly role: string;
  /** worktree の id。ベースで走ったサブエージェント（読むだけ）にはない */
  readonly worktree?: string;
  readonly pid: number;
  /** 子の pi に `--name` で渡した印。`ps` の argv に出る。古い行にはない */
  readonly token?: string;
  /** 子の起動時刻の文字列（`ps -p <pid> -o lstart=` の出力）。古い行にはない */
  readonly startToken?: string;
  /** 始まった時刻（ms） */
  readonly started: number;
  /** 終わった時刻（ms）。走っている間はない */
  readonly ended?: number;
  readonly state?: SubagentState;
  readonly reason?: string;
  readonly files?: readonly string[];
  readonly turns?: number;
  readonly spend?: string;
  /** 完了の知らせ（本文）。tick が 5 秒ごとに読んで渡し、渡した完了は記録に 1 行足す */
  readonly notice?: string;
  /** 報告を渡した時刻。渡した完了の記録にだけ入る */
  readonly delivered?: number;
}

/** 読む範囲。`days` を省けば `RECORD_DAYS` */
export interface ReadScope {
  readonly session?: string;
  readonly days?: number;
  readonly at: Date;
}

/** 1 行足す。その日のファイルに書く。保存場所のディレクトリがなければ作る */
export function appendRun(place: Place, record: RunRecord, at: Date): void {
  const file = dayFile(place, at);
  mkdirSync(place.dir, { recursive: true });
  appendFileSync(file, `${JSON.stringify(record)}\n`);
}

/**
 * 生存確認。
 *
 * シグナル 0 は「送らずに送れるかだけ見る」。投げなければ生きている。権限がない場合も投げるので、
 * 別のユーザーのプロセスは「死んでいる」と見える（自分のサブエージェントしか見ないので、これで足りる）。
 */
export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 記録 1 行の生死。テストが差し替える関数（`ps` を叩かない） */
export type CheckRecord = (record: RunRecord) => Liveness;

/** 既定の照合。startToken があれば `ps` の `lstart`、なければ `pidAlive`（古い行の移行） */
export function defaultCheck(record: RunRecord, run?: PsRun): Liveness {
  if (record.startToken !== undefined) {
    return checkPid(record.pid, record.startToken, run);
  }
  return pidAlive(record.pid) ? 'running' : 'ended';
}

/**
 * 走っているサブエージェントの行か。終わりの行があれば false。読めないときは走っている側（`ended` 以外は true）。
 *
 * メインエージェントの記憶ではなく記録で見るので、reload をまたいだサブエージェントにも効く。`check` はテストが差し替える関数。
 */
export function isRunning(record: RunRecord, check: CheckRecord = defaultCheck): boolean {
  return record.ended === undefined && check(record) !== 'ended';
}

/**
 * 1 行を記録にする。壊れた行（JSON でない・形が違う・session がない）は undefined。
 *
 * 型を書いた枠に 1 回だけ入れてから見る（`any` を各所に持ち回らない）。
 */
export function parseRun(line: string): RunRecord | undefined {
  const text = line.trim();
  if (text === '') {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  const fields = asFields(parsed);
  const { subagent, role, pid, started, session } = fields;
  if (typeof session !== 'string' || session === '') {
    return undefined;
  }
  if (typeof subagent !== 'string' || typeof role !== 'string' || typeof pid !== 'number') {
    return undefined;
  }
  if (typeof started !== 'number') {
    return undefined;
  }
  return {
    session,
    subagent,
    role,
    pid,
    started,
    ...(typeof fields.worktree === 'string' ? { worktree: fields.worktree } : {}),
    ...(typeof fields.token === 'string' ? { token: fields.token } : {}),
    ...(typeof fields.startToken === 'string' ? { startToken: fields.startToken } : {}),
    ...(typeof fields.ended === 'number' ? { ended: fields.ended } : {}),
    ...(isState(fields.state) ? { state: fields.state } : {}),
    ...(typeof fields.reason === 'string' ? { reason: fields.reason } : {}),
    ...(isPaths(fields.files) ? { files: fields.files } : {}),
    ...(typeof fields.turns === 'number' ? { turns: fields.turns } : {}),
    ...(typeof fields.spend === 'string' ? { spend: fields.spend } : {}),
    ...(typeof fields.notice === 'string' ? { notice: fields.notice } : {}),
    ...(typeof fields.delivered === 'number' ? { delivered: fields.delivered } : {}),
  };
}

/** 素の object を、欄だけを持つ枠として見る（`sub/spec.ts` の `asEvent` と同じ形） */
function asFields(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null ? { ...raw } : {};
}

/** 終わり方の 4 つのどれかか */
function isState(value: unknown): value is SubagentState {
  return value === 'done' || value === 'turn-limit' || value === 'error' || value === 'aborted';
}

/** パスの配列か */
function isPaths(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((path) => typeof path === 'string');
}

/** 保存場所の記録から、scope の範囲にあるものを始まった順に返す */
export function readRuns(place: Place, scope: ReadScope): RunRecord[] {
  const files = windowFiles(place, scope.at, scope.days ?? RECORD_DAYS);
  const records: RunRecord[] = [];
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      const record = parseRun(line);
      if (record === undefined) {
        continue;
      }
      if (scope.session !== undefined && record.session !== scope.session) {
        continue;
      }
      records.push(record);
    }
  }
  return records.toSorted((left, right) => left.started - right.started);
}

/**
 * その session の、走っているサブエージェントの行だけを返す。
 *
 * `readRuns` の範囲を `scope` で切り、subagent ごとにまとめる。同じ subagent に `ended` の行が
 * 1 つでもあれば終わり（事故の形でも走っていない）。なければ開始行を `check` に渡し、
 * `ended` 以外を返す。音の述語と、前のセッションのサブエージェントの告知が読む。
 */
export function runningRuns(
  place: Place,
  scope: ReadScope & { readonly session: string },
  check?: CheckRecord,
): RunRecord[] {
  const groups = new Map<string, RunRecord[]>();
  for (const record of readRuns(place, scope)) {
    const list = groups.get(record.subagent);
    if (list !== undefined) {
      list.push(record);
    } else {
      groups.set(record.subagent, [record]);
    }
  }
  const out: RunRecord[] = [];
  for (const records of groups.values()) {
    if (records.some((record) => record.ended !== undefined)) {
      continue;
    }
    const start = records[0];
    if (start !== undefined && isRunning(start, check)) {
      out.push(start);
    }
  }
  return out;
}

/**
 * 終わりのない開始行を終了行で閉じる。
 *
 * session の行を subagent ごとにまとめ、`ended` のない subagent の開始行を `check`
 * （既定は startToken があれば `ps` の `lstart`、なければ `pidAlive`）に渡す。`ended`
 * なら、開始行を写して `ended: now.getTime()`、`state: 'error'`、理由を足した行を
 * `appendRun` し、閉じた行を返す。`running` と `unknown` なら何もしない。`appendRun` が投げたら
 * そのまま投げる（呼ぶ側の `index.ts` が握る）。
 */
export function closeOrphans(input: {
  readonly place: Place;
  readonly session: string;
  readonly check?: CheckRecord;
  readonly now: Date;
}): readonly RunRecord[] {
  const { place, session, check, now } = input;
  const groups = new Map<string, RunRecord[]>();
  for (const record of readRuns(place, { session, at: now })) {
    const list = groups.get(record.subagent);
    if (list !== undefined) {
      list.push(record);
    } else {
      groups.set(record.subagent, [record]);
    }
  }
  const closed: RunRecord[] = [];
  for (const records of groups.values()) {
    if (records.some((record) => record.ended !== undefined)) {
      continue;
    }
    for (const start of records) {
      if (isRunning(start, check)) {
        continue;
      }
      const done: RunRecord = {
        ...start,
        ended: now.getTime(),
        state: 'error',
        reason: 'orphan: start without end (closed on session_start)',
      };
      appendRun(place, done, now);
      closed.push(done);
    }
  }
  return closed;
}

/** 走行を指す値。session と subagent と started の 3 つで 1 つに決まる */
export function runKey(record: RunRecord): string {
  return JSON.stringify([record.session, record.subagent, record.started]);
}

/** 渡した完了の行から、渡し済みの走行を集める */
export function deliveredKeys(records: readonly RunRecord[]): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const record of records) {
    if (record.delivered !== undefined) {
      keys.add(runKey(record));
    }
  }
  return keys;
}

/** 報告がまだ渡されていない完了の行か */
export function isWaiting(record: RunRecord, delivered: ReadonlySet<string>): boolean {
  if (record.ended === undefined || record.notice === undefined) {
    return false;
  }
  if (record.delivered !== undefined) {
    return false;
  }
  return !delivered.has(runKey(record));
}

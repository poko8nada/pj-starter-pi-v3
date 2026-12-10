/**
 * assistant の一時保存先。
 *
 * リポジトリと親セッションごとに 1 つのディレクトリを切り、その中でワークツリーと子の会話を
 * 別々に置く。保存先は OS の一時領域で、そのユーザーだけが入れる。
 *
 *   <root>/<プロジェクト名>-<識別子>/<親セッションID>/
 *     ├── worktrees/<子の名前>/
 *     └── conversations/<子の名前>.jsonl
 *
 * 子の名前は `<ロール名>-NN`。番号はセッションでの通し番号で、残っている会話から数える。
 * 独自の台帳は持たない（置いてあるものから決まる）。
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { errorCode } from '../error.ts';

/** 保存先のルート。ユーザーごとに分ける */
export function rootFor(uid: number | undefined): string {
  return join(tmpdir(), `pi-assistant-${uid === undefined ? 'user' : uid}`);
}

/** リポジトリの頂点から、同じ名前のリポジトリを区別する名前にする */
export function projectKey(toplevel: string): string {
  const id = createHash('sha1').update(toplevel).digest('hex').slice(0, 8);
  return `${basename(toplevel)}-${id}`;
}

/** 1 つの親セッションが使う保存先 */
export interface Place {
  readonly root: string;
  /** リポジトリごとの名前 */
  readonly project: string;
  /** 親セッションの id */
  readonly session: string;
  /** セッションのディレクトリ */
  readonly dir: string;
  readonly worktrees: string;
  readonly conversations: string;
}

/** 場所を決める。作らない */
export function placeFor(root: string, project: string, session: string): Place {
  const dir = join(root, project, session);
  return {
    root,
    project,
    session,
    dir,
    worktrees: join(dir, 'worktrees'),
    conversations: join(dir, 'conversations'),
  };
}

/** 保存先を作る。そのユーザーだけが入れるようにする */
export function ensurePlace(place: Place): void {
  for (const dir of [
    place.root,
    join(place.root, place.project),
    place.dir,
    place.worktrees,
    place.conversations,
  ]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

/** 子の会話のファイル。pi に `--session` で渡す */
export function conversationFile(place: Place, name: string): string {
  return join(place.conversations, `${name}.jsonl`);
}

/** 子のワークツリーの場所 */
export function worktreePath(place: Place, name: string): string {
  return join(place.worktrees, name);
}

/** 子の名前。`<ロール名>-NN`。番号は 2 桁に揃える（100 以上はそのまま） */
export function nameOf(role: string, number: number): string {
  return `${role}-${String(number).padStart(2, '0')}`;
}

/** 子の名前からロールを読む。`<ロール名>-NN` の形でなければ undefined */
export function roleOf(name: string): string | undefined {
  const found = /^(.+)-(\d+)$/.exec(name);
  return found === null ? undefined : found[1];
}

/** 残っている会話から、最後に使った番号を読む。なければ 0 */
export function highestInNames(names: readonly string[]): number {
  let highest = 0;
  for (const name of names) {
    const found = /-(\d+)\.jsonl$/.exec(name);
    if (found === null) {
      continue;
    }
    const number = Number(found[1]);
    if (Number.isInteger(number) && number > highest) {
      highest = number;
    }
  }
  return highest;
}

/** 残っている会話から、最後に使った番号を読む。場所がまだないだけなら 0 */
export function highestNumber(place: Place): number {
  try {
    return highestInNames(readdirSync(place.conversations));
  } catch (error) {
    // 読めないなら、名前の取り違えを避けるため投げる
    if (errorCode(error) === 'ENOENT') {
      return 0;
    }
    throw error;
  }
}

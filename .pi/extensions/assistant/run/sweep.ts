/**
 * 親セッションの開始と終了で、一時データを片付ける。
 *
 * 保存先は `<root>/<project>/<session>/`。開始時は、このリポジトリの場所のうち、
 * 生きている親が持っていないものを消す。終了時は、自分の場所を消す。
 *
 * 使用中かは、場所の `lock.json` を持つプロセスの生死で決める。ロックがなければ使用中でない。
 * 生死を確かめられないときは、使用中として残す。
 * ワークツリーは、git に登録されていて、その場所の `worktrees/` の下にあるものだけを外す。
 * 登録一覧を取得できず確認できないときは、その場所を配下ごと残す。
 */

import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { lockFile, lockHeld, readLock } from './lock.ts';
import { removeWorktreesUnder, type AssistantGit } from './worktree.ts';

/** 片付けに要る材料 */
export interface SweepInput {
  /** 保存先のルート */
  readonly root: string;
  /** リポジトリごとの名前 */
  readonly project: string;
  /** リポジトリの頂点。ワークツリーの登録を外すのに使う */
  readonly repo: string;
  readonly git: AssistantGit;
  /** pid のプロセスが生きているか */
  readonly alive: (pid: number) => boolean;
}

/** このリポジトリの場所（セッションのディレクトリ名）の一覧。なければ空 */
export function placesUnder(input: SweepInput): string[] {
  try {
    return readdirSync(join(input.root, input.project), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .toSorted();
  } catch {
    return [];
  }
}

/** 場所を消したか、残したかと、その理由である。 */
export type PlaceRemoval =
  | { readonly kind: 'removed' }
  | { readonly kind: 'kept'; readonly reason: string };

/** 1 つの場所を消す。ワークツリーの登録を外してから、ディレクトリを消す。登録状態を確認できない場合は残す */
export function removePlace(input: SweepInput & { readonly session: string }): PlaceRemoval {
  const dir = join(input.root, input.project, input.session);
  const removal = removeWorktreesUnder(input.git, input.repo, join(dir, 'worktrees'));
  if (removal.kind === 'failed') {
    return { kind: 'kept', reason: removal.reason };
  }
  rmSync(dir, { recursive: true, force: true });
  return { kind: 'removed' };
}

/**
 * 使用中でない場所を消す。消したセッションの id を返す。
 *
 * `keep` は、使用中でなくても残す（`/reload` の自分の場所）。
 */
export function sweepPlaces(input: SweepInput & { readonly keep: readonly string[] }): string[] {
  const removed: string[] = [];
  for (const session of placesUnder(input)) {
    if (input.keep.includes(session)) {
      continue;
    }
    const dir = join(input.root, input.project, session);
    if (lockHeld(readLock(dir), input.alive)) {
      continue;
    }
    // ロックがあるのに読めないなら、使用中かを判断できない。残す
    if (existsSync(lockFile(dir)) && readLock(dir) === undefined) {
      continue;
    }
    if (removePlace({ ...input, session }).kind === 'removed') {
      removed.push(session);
    }
  }
  return removed;
}

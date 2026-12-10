/**
 * 親セッションのロック。
 *
 * 一時データが「使用中か」は、その親セッションのディレクトリに置いたロックで決める。
 * ロックを持つプロセスが生きていれば使用中、いなければ残骸として片付けてよい。
 *
 * 判定は pid だけで行う。pid の使い回しで「使用中」と見えることはありうるが、その場合は
 * 削除が次に回るだけで、消してはいけないものは消えない。
 */

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Type } from 'typebox';
import { Check } from 'typebox/value';

/** ロックに書くもの。誰がいつ取ったか */
export interface LockRecord {
  readonly pid: number;
  readonly session: string;
  readonly at: number;
}

const LockSchema = Type.Object({
  pid: Type.Integer({ minimum: 1 }),
  session: Type.String({ minLength: 1 }),
  at: Type.Number(),
});

/** ロックのファイル */
export function lockFile(dir: string): string {
  return join(dir, 'lock.json');
}

/** ロックを書く。セッションの開始時に 1 回 */
export function writeLock(dir: string, record: LockRecord): void {
  writeFileSync(lockFile(dir), JSON.stringify(record), { mode: 0o600 });
}

/** ロックを読む。ない・壊れている場合は undefined */
export function readLock(dir: string): LockRecord | undefined {
  let text: string;
  try {
    text = readFileSync(lockFile(dir), 'utf8');
  } catch {
    return undefined;
  }
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return undefined;
  }
  return Check(LockSchema, document) ? document : undefined;
}

/** ロックを消す。セッションの終了時に 1 回 */
export function removeLock(dir: string): void {
  rmSync(lockFile(dir), { force: true });
}

/** 失敗の種類を表す */
function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

/**
 * pid のプロセスが生きているか。
 *
 * 権限がない（`EPERM`）場合は生きていると見る。分からないときは「使用中」に倒す。
 */
export function aliveByKill(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return errorCode(error) === 'EPERM';
  }
}

/** ロックを持つプロセスが生きているか。ロックがなければ false */
export function lockHeld(record: LockRecord | undefined, alive: (pid: number) => boolean): boolean {
  return record === undefined ? false : alive(record.pid);
}

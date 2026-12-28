/**
 * Pi の準備とこちらの準備を照合する。5 項目が同じときだけ `match` になる。
 */
import { isDeepStrictEqual } from 'node:util';
import type { CompareResult, CompareField, PreparedCompaction, PreparedMessage } from './types.ts';

/** 2 つのメッセージ列が順序を含めて同じ内容か */
function messagesEqual(a: readonly PreparedMessage[], b: readonly PreparedMessage[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return a.every((message, index) => isDeepStrictEqual(message, b[index]));
}

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const value of a) {
    if (!b.has(value)) {
      return false;
    }
  }
  return true;
}

/** 2 つの準備を比べ、不一致の field 名を返す。 */
export function compare(ours: PreparedCompaction, theirs: PreparedCompaction): CompareResult {
  const fields: CompareField[] = [];
  if (ours.firstKeptEntryId !== theirs.firstKeptEntryId) {
    fields.push('firstKeptEntryId');
  }
  if (!messagesEqual(ours.messagesToSummarize, theirs.messagesToSummarize)) {
    fields.push('messagesToSummarize');
  }
  if (!messagesEqual(ours.turnPrefixMessages, theirs.turnPrefixMessages)) {
    fields.push('turnPrefixMessages');
  }
  if (ours.previousSummary !== theirs.previousSummary) {
    fields.push('previousSummary');
  }
  if (
    !setsEqual(ours.fileOps.read, theirs.fileOps.read) ||
    !setsEqual(ours.fileOps.written, theirs.fileOps.written) ||
    !setsEqual(ours.fileOps.edited, theirs.fileOps.edited)
  ) {
    fields.push('fileOps');
  }
  if (fields.length === 0) {
    return { kind: 'match' };
  }
  return { kind: 'mismatch', fields };
}

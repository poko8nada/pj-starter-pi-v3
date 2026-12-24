/**
 * フッター、チャット、`/precompact` の文言である。数字は `formatCount` で整える。
 *
 * 文面の持ち主はこの 1 ファイルだけにする。`index.ts` はここから引く。
 */
import { formatCount } from './count.ts';

export type StatusState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'preparing' }
  | { readonly kind: 'ready'; readonly before: number; readonly after: number }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'applied'; readonly before: number; readonly after: number }
  | { readonly kind: 'discarded' };

export type NotifiableStatus = Extract<StatusState, { kind: 'preparing' | 'ready' | 'applied' }>;

/** チャットに出す短い通知の種類である。 */
export type NoticeKind = 'on' | 'off' | 'nothing' | 'running';

/** 準備を捨てたときの警告である。理由を持たない。 */
export const FALLBACK_TEXT = 'precompact: failed; default compaction will run';

/** チャットに出す文言である。`preparing` と `ready` と `applied` だけを受け取る。 */
export function chatText(status: NotifiableStatus): string {
  let text: string;
  switch (status.kind) {
    case 'preparing':
      text = 'precompact: preparing…';
      break;
    case 'ready':
      text = `precompact: ready (${formatCount(status.before)} → ${formatCount(status.after)})`;
      break;
    case 'applied':
      text = `precompact: applied (${formatCount(status.before)} → ${formatCount(status.after)})`;
      break;
  }
  return text;
}

/** チャットに出す短い通知である。 */
export function noticeText(notice: NoticeKind): string {
  let text: string;
  switch (notice) {
    case 'on':
      text = 'precompact: on';
      break;
    case 'off':
      text = 'precompact: off';
      break;
    case 'nothing':
      text = 'precompact: nothing to prepare';
      break;
    case 'running':
      text = 'precompact: running';
      break;
  }
  return text;
}

/** 要約が失敗したときの警告である。理由を入れる。 */
export function failureText(reason: string): string {
  return `precompact: failed (${reason}); default compaction will run`;
}

/** `context-precompact.json` が壊れているときの警告である。 */
export function brokenText(reason: string): string {
  return `context-precompact: settings broken (${reason})`;
}

/** フッターに出す文言である。なければ `undefined` で clear する。 */
export function statusText(state: StatusState): string | undefined {
  let text: string | undefined;
  switch (state.kind) {
    case 'preparing':
    case 'ready':
    case 'applied':
      text = chatText(state);
      break;
    case 'failed':
      text = 'precompact: failed';
      break;
    case 'discarded':
    case 'idle':
      text = undefined;
      break;
  }
  return text;
}

/** `/precompact` の status 行に出す文言である。 */
export function statusLine(state: StatusState): string {
  let text: string;
  switch (state.kind) {
    case 'idle':
      text = 'idle';
      break;
    case 'preparing':
      text = 'preparing';
      break;
    case 'ready':
      text = `ready (${formatCount(state.before)} → ${formatCount(state.after)})`;
      break;
    case 'applied':
      text = `applied (${formatCount(state.before)} → ${formatCount(state.after)})`;
      break;
    case 'failed':
      text = `failed (${state.reason})`;
      break;
    case 'discarded':
      text = 'discarded';
      break;
  }
  return text;
}

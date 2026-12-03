/**
 * thinking-scrub のテストが使うファクトリである。
 *
 * thinking の本文と印と assistant メッセージを作る。
 * 退化した thinking が既定の本文である（形はホスト、中身は機能）。
 * pi の `usage` と型はここで作る。同じものを作らない。
 *
 * 値と文字列を組み立てるが、`scrubWiring` は `settingsDirWith` で一時ファイルを開く。
 * テストの外から読まれても、何も起きずに止まらない。
 */
import type { MessageEndEvent } from '@earendil-works/pi-coding-agent';
import { settingsDirWith } from '../../../test/settings.fixture.ts';
import { createScrubWiring, type ScrubWiring } from './index.ts';
import { emptyGuard, observe, type GuardStep } from './live/guard.ts';
import type { ThinkingBlock } from './scrub/message.ts';
import { readSettings } from './settings/read.ts';
import { defaultSettings, type SettingsRead, type Tuning } from './settings/schema.ts';

export type PiAssistantMessage = MessageEndEvent['message'];

/** pi の `usage` を作る */
export function piUsage() {
  return {
    input: 1,
    output: 1,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 2,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

/** 退化の前後の印である。`degenerate()` と期待値を同じ値から組む。 */
export const DEGENERATE_PREFIX = 'foo';
export const DEGENERATE_SUFFIX = 'bar';
export const DEGENERATE_UNIT = 'the *';
export const DEGENERATE_REPEATS = 12;

/** 退化ではない thinking の本文である。 */
export const NORMAL_THINKING = 'normal thinking here';

/** 周期の検出に使う 4 文字の単位である。 */
export const PERIODIC_UNIT = 'abcd';

/** 退化した thinking の本文である。前後の印の間に短い周期が続く。 */
export function degenerate(): string {
  return `${DEGENERATE_PREFIX}${DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS)}${DEGENERATE_SUFFIX}`;
}

/** `degenerate()` をまとめた後の本文である。前後の印を空白 1 個でつなげる。 */
export function degenerateExpected(): string {
  return `${DEGENERATE_PREFIX} ${DEGENERATE_SUFFIX}`;
}

/** 文ループの 1 文である。`index` で文面を変える。 */
export function loopSentence(index: number): string {
  return `scrub loop ${index} proceeds with steady reasoning about the task and its details.`;
}

/** 単位検出の 1 文である。`mark` で末尾の印を選ぶ。 */
export function unitSentence(index: number, mark = '.'): string {
  return `analysis ${index} proceeds with steady reasoning about the task${mark}`;
}

/** 同じ文を 3 つ並べた長い 1 文である。 */
export function longUnitSentence(index: number): string {
  return `${unitSentence(index, '')} ${unitSentence(index, '')} ${unitSentence(index, '')}.`;
}

/** 反復のない 1 文である。 */
export function plainSentence(index = 0): string {
  return `plain note ${index} walks through a different idea about the task at hand.`;
}

/** 退化した文字の周期を中に含む 1 文である。 */
export function charLoopSentence(index: number): string {
  return `${DEGENERATE_UNIT} ${index} thinks ${DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS)} end.`;
}

/** 文の並びを `cycles` 回つなげる。区切りは既定で空白 1 個である。 */
export function cycleText(pattern: readonly string[], cycles: number, sep = ' '): string {
  return Array.from({ length: cycles }, () => pattern.join(' ')).join(sep);
}

/** 文を 1 つずつ足して `length` 文字まで切り詰める。 */
function filledWith(sentence: (index: number) => string, length: number): string {
  const parts: string[] = [];
  let index = 0;
  let text = '';
  while (text.length < length) {
    parts.push(sentence(index));
    index += 1;
    text = parts.join(' ');
  }
  return text.slice(0, length);
}

/** `loopSentence` の 3 文周期で `length` 文字の thinking を作る。`base` は開始番号である。 */
export function thinkingWithRun(length: number, base = 0): string {
  return filledWith((index) => loopSentence(base + (index % 3)), length);
}

/** `plainSentence` を `length` 文字まで並べた thinking である。 */
export function plainThinking(length: number): string {
  return filledWith(plainSentence, length);
}

/** assistant メッセージを作る。既定は退化した thinking 1 件である。 */
export function assistantMessage(overrides: Partial<PiAssistantMessage> = {}): PiAssistantMessage {
  const base: PiAssistantMessage = {
    role: 'assistant',
    content: [{ type: 'thinking', thinking: degenerate(), thinkingSignature: 'reasoning_content' }],
    api: 'openai-completions',
    provider: 'opencode-go',
    model: 'deepseek-v4.1-flash',
    usage: piUsage(),
    stopReason: 'stop',
    timestamp: 123,
  };
  return Object.assign({}, base, overrides);
}

/** thinking 1 件の assistant メッセージを作る。署名は省ける。 */
export function assistantThinking(thinking: string, signature?: string): PiAssistantMessage {
  const block: ThinkingBlock =
    signature === undefined
      ? { type: 'thinking', thinking }
      : { type: 'thinking', thinking, thinkingSignature: signature };
  return assistantMessage({ content: [block] });
}

/** テストが期待する文言を 1 箇所に集める。製品の文言は実装側にもあるため、変えるときは両方を修正する。 */
export const SCRUB_PREFIX = 'thinking-scrub:';
export const SCRUB_REMOVED_MARK = 'thinking-scrub: removed';
export const SCRUB_OFF_LINE = 'thinking-scrub: off';
export const SCRUB_ON_LINE = 'thinking-scrub: on';
export const SCRUB_SHOW_LINE = 'thinking-scrub: show';
export const SCRUB_HIDE_LINE = 'thinking-scrub: hide';
export const SCRUB_USAGE_LINE = 'thinking-scrub usage: /thinking-scrub [on|off|show|hide]';
export const SCRUB_SHOW_ON = 'show: on';
export const SCRUB_SHOW_OFF = 'show: off';
export const SCRUB_REMOVED_LABEL = 'removed:';
export const SCRUB_BROKEN_MARK = 'broken';
export const SCRUB_DEFAULTS_MARK = 'defaults';
export const SCRUB_LAST_NONE = 'last: まだない';

/** 配線を作る。既定は空の設定の一時ディレクトリと固定時刻で動く。 */
export function scrubWiring(
  options: {
    readonly settingsDir?: string;
    readonly readSettings?: () => SettingsRead;
    readonly followUp?: (content: string) => void;
  } = {},
): ScrubWiring {
  const dir = options.settingsDir ?? settingsDirWith({});
  return createScrubWiring({
    settingsDir: dir,
    now: () => 7,
    followUp: options.followUp ?? (() => undefined),
    readSettings: options.readSettings ?? (() => readSettings(dir)),
  });
}

/** 既定のガードで thinking を 1 回見る。 */
export function observeIn(thinking: string, tuning: Tuning = defaultSettings()): GuardStep {
  return observe(emptyGuard(), thinking, tuning, () => true);
}

/** 削除の通知の 1 行を作る。 */
export function removedLine(runs: number, chars: number): string {
  return `${SCRUB_REMOVED_MARK} ${runs} (${chars} chars)`;
}

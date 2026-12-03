import { describe, expect, it } from 'vitest';
import type { MessageEndEvent } from '@earendil-works/pi-coding-agent';
import {
  DEGENERATE_PREFIX,
  DEGENERATE_REPEATS,
  DEGENERATE_SUFFIX,
  DEGENERATE_UNIT,
  NORMAL_THINKING,
  PERIODIC_UNIT,
  assistantMessage,
  assistantThinking,
  degenerate,
  degenerateExpected,
  piUsage,
} from '../scrub.fixture.ts';
import { defaultSettings } from '../settings/schema.ts';
import { scrubMessage } from './message.ts';

type AgentMessage = MessageEndEvent['message'];
type UserMessage = Extract<AgentMessage, { role: 'user' }>;

const tuning = defaultSettings();

function thinkingAt(
  message: AgentMessage,
  index = 0,
): { readonly thinking: string; readonly thinkingSignature?: string } {
  if (message.role !== 'assistant') {
    throw new Error('message must be assistant');
  }
  const block = message.content.at(index);
  if (
    typeof block !== 'object' ||
    block === null ||
    !('thinking' in block) ||
    typeof block.thinking !== 'string'
  ) {
    throw new Error('first block must be thinking');
  }
  return block;
}

describe('メッセージの除去', () => {
  it('(happy) 退化した thinking が 1 つの assistant → 本文が置き換わり他のフィールドが保たれる', () => {
    const message: AgentMessage = assistantMessage();
    if (message.role !== 'assistant') {
      throw new Error('message must be assistant');
    }
    const scrubbed = scrubMessage(message, tuning);
    expect(scrubbed).toBeDefined();
    if (scrubbed === undefined) {
      throw new Error('scrubbed must be defined');
    }
    if (scrubbed.message.role !== 'assistant') {
      throw new Error('message must be assistant');
    }
    const block = thinkingAt(scrubbed.message);
    expect(block.thinking).toBe(degenerateExpected());
    expect(block.thinkingSignature).toBe(thinkingAt(message).thinkingSignature);
    expect(scrubbed.message.usage).toEqual(piUsage());
    expect(scrubbed.message.stopReason).toBe(message.stopReason);
    expect(scrubbed.message.timestamp).toBe(message.timestamp);
    expect(scrubbed.removed).toBe(1);
    expect(scrubbed.chars).toBe(degenerate().length - degenerateExpected().length);
  });

  it('(happy) thinkingSignature が reasoning の退化した thinking → 差し替わる', () => {
    const message = assistantThinking(degenerate(), 'reasoning');
    const scrubbed = scrubMessage(message, tuning);
    if (scrubbed === undefined) {
      throw new Error('must be scrubbed');
    }
    expect(thinkingAt(scrubbed.message).thinking).toBe(degenerateExpected());
  });

  it('(happy) thinkingSignature が reasoning_text の退化した thinking → 差し替わる', () => {
    const message = assistantThinking(degenerate(), 'reasoning_text');
    const scrubbed = scrubMessage(message, tuning);
    if (scrubbed === undefined) {
      throw new Error('must be scrubbed');
    }
    expect(thinkingAt(scrubbed.message).thinking).toBe(degenerateExpected());
  });

  it('(boundary) char.minLength が本文より大きい → 差し替えない', () => {
    const strict = { ...tuning, char: { ...tuning.char, minLength: 100 } };
    const message = assistantThinking(degenerate(), 'reasoning_content');
    expect(scrubMessage(message, strict)).toBeUndefined();
  });

  it('(boundary) 署名がない thinking → 差し替えない', () => {
    const message = assistantMessage({
      content: [{ type: 'thinking', thinking: degenerate() }],
    });
    expect(scrubMessage(message, tuning)).toBeUndefined();
  });

  it('(boundary) thinkingSignature が JSON 文字列 → 差し替えない', () => {
    const signature = '{"reasoning_details":[]}';
    const message = assistantMessage({
      content: [{ type: 'thinking', thinking: degenerate(), thinkingSignature: signature }],
    });
    expect(scrubMessage(message, tuning)).toBeUndefined();
  });

  it('(boundary) thinking を含まない content → 差し替えない', () => {
    const message = assistantMessage({ content: [{ type: 'text', text: NORMAL_THINKING }] });
    expect(scrubMessage(message, tuning)).toBeUndefined();
  });

  it('(boundary) redacted が true の thinking → 差し替えない', () => {
    const message = assistantMessage({
      content: [
        {
          type: 'thinking',
          thinking: degenerate(),
          thinkingSignature: 'reasoning_content',
          redacted: true,
        },
      ],
    });
    expect(scrubMessage(message, tuning)).toBeUndefined();
  });

  it('(boundary) role が assistant 以外 → 差し替えない', () => {
    const user: UserMessage = {
      role: 'user',
      content: [{ type: 'text', text: degenerate() }],
      timestamp: 1,
    };
    expect(scrubMessage(user, tuning)).toBeUndefined();
  });

  it('(happy) 2 ブロックのうち 1 つだけ退化 → その 1 つだけ差し替わる', () => {
    const fresh = NORMAL_THINKING;
    const message = assistantMessage({
      content: [
        { type: 'thinking', thinking: degenerate(), thinkingSignature: 'reasoning_content' },
        { type: 'thinking', thinking: fresh, thinkingSignature: 'reasoning_content' },
      ],
    });
    const scrubbed = scrubMessage(message, tuning);
    expect(scrubbed).toBeDefined();
    if (scrubbed === undefined) {
      throw new Error('scrubbed must be defined');
    }
    if (scrubbed.message.role !== 'assistant') {
      throw new Error('message must be assistant');
    }
    expect(scrubbed.message.content).toHaveLength(2);
    expect(thinkingAt(scrubbed.message).thinking).toBe(degenerateExpected());
    expect(scrubbed.message.content.at(1)).toEqual({
      type: 'thinking',
      thinking: fresh,
      thinkingSignature: 'reasoning_content',
    });
  });

  it('(empty) 本文が全部 1 つの区間 → 差し替えない', () => {
    const fullRun = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);
    const message = assistantThinking(fullRun, 'reasoning_content');
    expect(scrubMessage(message, tuning)).toBeUndefined();
  });

  it('(happy) 全部区間のブロックと 2 区間を含むブロックが並ぶ → removed が 2 で chars が差分になる', () => {
    const fullRun = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);
    const middle = NORMAL_THINKING;
    const charBlock = PERIODIC_UNIT.repeat(15);
    const twoRuns = `${DEGENERATE_PREFIX}${DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS)} ${middle} ${charBlock}${DEGENERATE_SUFFIX}`;
    const expectedSecond = `${DEGENERATE_PREFIX} ${middle} ${DEGENERATE_SUFFIX}`;
    const message = assistantMessage({
      content: [
        { type: 'thinking', thinking: fullRun, thinkingSignature: 'reasoning_content' },
        { type: 'thinking', thinking: twoRuns, thinkingSignature: 'reasoning_content' },
      ],
    });
    const scrubbed = scrubMessage(message, tuning);
    expect(scrubbed).toBeDefined();
    if (scrubbed === undefined) {
      throw new Error('scrubbed must be defined');
    }
    expect(scrubbed.removed).toBe(2);
    expect(scrubbed.chars).toBe(twoRuns.length - expectedSecond.length);
    if (scrubbed.message.role !== 'assistant') {
      throw new Error('message must be assistant');
    }
    expect(scrubbed.message.content).toHaveLength(2);
    expect(thinkingAt(scrubbed.message, 1).thinking).toBe(expectedSecond);
  });
});

import { describe, expect, it } from 'vitest';
import { adrNo, normalPlan, planDoc, planFile, planId } from './collect.fixture.ts';
import { collectPlan, noOf, planName } from './collect.mjs';

describe('planName', () => {
  it('(happy) NN付き01-alpha.md → 番号とidを出す', () => {
    expect(planName(planFile)).toEqual({ nn: '01', id: planId });
  });

  it('(error) 番号の無いalpha.md → 投げる', () => {
    expect(() => planName(`${planId}.md`)).toThrow();
  });
});

describe('noOf', () => {
  it('(happy) plan md の No 行 → No を読む', () => {
    expect(noOf(normalPlan)).toBe(adrNo);
  });

  it('(empty) Noの無いplan md → null', () => {
    expect(noOf(planDoc({ name: planId, notes: 'a hole' }))).toBeNull();
  });
});

describe('collectPlan with review', () => {
  it('(happy) review の指摘がある → collectPlan が拾う', () => {
    const doc = planDoc({ no: adrNo, name: planId, notes: 'なし', review: ['work review hole'] });
    const items = collectPlan(doc);
    expect(items.map((item) => item.finding)).toContain('work review hole');
    expect(items.map((item) => item.place)).toContain('Work Review Round 1');
  });
});

describe('collectPlan with Policy', () => {
  it('(happy) planDoc に Policy の観点を渡す → Policy の指摘が残りとして出る', () => {
    const doc = planDoc({
      no: adrNo,
      name: planId,
      notes: 'なし',
      review: ['Policy: a policy hole'],
    });
    const items = collectPlan(doc);
    expect(items.map((item) => item.finding)).toContain('a policy hole');
  });
});

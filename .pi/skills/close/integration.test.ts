import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adrNo, planDoc, planFile, planId } from './scripts/collect.fixture.ts';
import { cycleTree } from './scripts/cycle.fixture.ts';
import { writeClose } from './scripts/collect.mjs';

describe('writeClose', () => {
  it('(happy) 通常 2 件の一時ツリーで収集する → NN の数値の順に並ぶ', () => {
    const cycle = cycleTree();
    const text = readFileSync(writeClose(cycle), 'utf8');
    expect(text).toContain(`### 01 ${planId} (ADR ${adrNo})`);
    expect(text).toContain(`### 02 beta (ADR ${adrNo})`);
    expect(text.indexOf(`### 01 ${planId}`)).toBeLessThan(text.indexOf('### 02 beta'));
  });

  it('(happy) Noの無いplan mdがある → 見出しが `ADR 未特定` になる', () => {
    const cycle = cycleTree({
      plans: [{ file: planFile, doc: planDoc({ name: planId, notes: 'a hole' }) }],
    });
    const text = readFileSync(writeClose(cycle), 'utf8');
    expect(text).toContain(`### 01 ${planId} (ADR 未特定)`);
  });

  it('(happy) 番号行の下に文脈がある → 文脈を保つ', () => {
    const cycle = cycleTree();
    const closePath = writeClose(cycle);
    const first = readFileSync(closePath, 'utf8');
    const numbered = first.split('\n').find((line) => /^\d+\. /.test(line));
    expect(numbered).toBeDefined();
    if (numbered === undefined) return;
    writeFileSync(closePath, first.replace(`${numbered}\n`, `${numbered}\n  - kept context\n`));
    const second = readFileSync(writeClose(cycle), 'utf8');
    expect(second).toContain('kept context');
  });
});

describe('collectPlan with review', () => {
  it('(happy) review の指摘がある → collectPlan が拾い、writeClose が ## Collected に書く', () => {
    const doc = planDoc({ no: adrNo, name: planId, notes: 'なし', review: ['work review hole'] });
    const cycle = cycleTree({ plans: [{ file: planFile, doc }] });
    const text = readFileSync(writeClose(cycle), 'utf8');
    expect(text).toContain(`### 01 ${planId} (ADR ${adrNo})`);
    expect(text).toMatch(/^1\. /m);
  });

  it('(empty) planDoc に review で なし を渡す → ## Collected が なし になる', () => {
    const cycle = cycleTree({
      plans: [
        {
          file: planFile,
          doc: planDoc({ no: adrNo, name: planId, notes: 'なし', review: ['なし'] }),
        },
      ],
    });
    const closePath = writeClose(cycle);
    const text = readFileSync(closePath, 'utf8');
    expect(text).toContain('## Collected\n\nなし');
  });

  it('(happy) 再実行で番号下の文脈を保つ → 鍵が `<plan id>:<line>` のままで文脈が残る', () => {
    const cycle = cycleTree({
      plans: [{ file: planFile, doc: planDoc({ no: adrNo, name: planId, notes: 'first hole' }) }],
      close: null,
    });
    const closePath = writeClose(cycle);
    const first = readFileSync(closePath, 'utf8');
    const numbered = first.split('\n').find((line) => /^\d+\. /.test(line));
    expect(numbered).toBeDefined();
    if (numbered === undefined) return;
    writeFileSync(closePath, first.replace(`${numbered}\n`, `${numbered}\n  - kept context\n`));
    writeFileSync(
      join(cycle, 'plan', '02-beta.md'),
      planDoc({ no: adrNo, name: 'beta', notes: 'second hole' }),
    );
    const again = readFileSync(writeClose(cycle), 'utf8');
    expect(again).toContain('  - kept context');
    expect(again).toMatch(/^1\. /m);
    expect(again).toMatch(/^2\. /m);
    expect(again).toContain('second hole');
    expect(again).toContain(`### 01 ${planId} (ADR ${adrNo})`);
  });
});

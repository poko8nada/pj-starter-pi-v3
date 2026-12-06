/**
 * `scripts/harness-sync/display/index.mjs` の振る舞いを試す。
 *
 * `formatLines` は純粋に表示の行を作る。行の形は fixture から組み立て、見出しに付く説明の文はそのまま expected に書く。
 */

import { describe, expect, it } from 'vitest';
import {
  countLine,
  indented,
  MISSING,
  COPY,
  pullLine,
  pushLine,
} from '../../../test/scripts.fixture.ts';
import { installLine } from '../harness-sync.fixture.ts';
import { formatLines } from './index.mjs';

describe('formatLines', () => {
  it('(happy) missing と copy がある → 見出し、missing (n):、copy (n): の順に出る', () => {
    const starter = '/tmp/origin';
    const root = '/tmp/local';
    const missing = '.pi/b.ts';
    const rel = '.pi/a.ts';
    const lines = formatLines('pull', {
      starter,
      root,
      diff: { copy: [rel], missing: [missing] },
      install: null,
      run: false,
    });
    expect(lines[0]).toBe(pullLine(starter, root));
    expect(lines[1]).toBe(
      `${countLine(MISSING, [missing].length)} these patterns matched nothing in the source.`,
    );
    expect(lines[2]).toBe(indented(missing));
    expect(lines[3]).toBe(
      `${countLine(COPY, [rel].length)} these files are new or different and will be copied.`,
    );
    expect(lines[4]).toBe(indented(rel));
    expect(lines[5]).toBe('dry run. Add --run to copy.');
  });

  it('(empty) missing も copy も空 → missing: none と copy: none が出る', () => {
    const lines = formatLines('pull', {
      starter: '/tmp/origin',
      root: '/tmp/local',
      diff: { copy: [], missing: [] },
      install: null,
      run: false,
    });
    expect(lines).toContain('missing: none');
    expect(lines).toContain('copy: none');
    expect(lines).toContain('dry run. Add --run to copy.');
  });

  it('(happy) push → push: の見出しになる', () => {
    const starter = '/tmp/origin';
    const root = '/tmp/local';
    const lines = formatLines('push', {
      starter,
      root,
      diff: { copy: [], missing: [] },
      install: null,
      run: false,
    });
    expect(lines[0]).toBe(pushLine(root, starter));
  });

  it('(happy) install が true → 向きの行の次に install: .pi が出る', () => {
    const lines = formatLines('pull', {
      starter: '/tmp/origin',
      root: '/tmp/local',
      diff: { copy: [], missing: [] },
      install: '.pi',
      run: false,
    });
    expect(lines[0]).toBe(pullLine('/tmp/origin', '/tmp/local'));
    expect(lines[1]).toBe(installLine('.pi'));
  });

  it('(happy) run が true → dry run の案内を出さない', () => {
    const lines = formatLines('pull', {
      starter: '/tmp/origin',
      root: '/tmp/local',
      diff: { copy: [], missing: [] },
      install: null,
      run: true,
    });
    expect(lines).not.toContain('dry run. Add --run to copy.');
  });
});

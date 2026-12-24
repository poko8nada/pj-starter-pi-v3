/**
 * `starter/sync/display/index.ts` の表示を試す。
 *
 * `formatLines` は材料から行を組み立てる。行の形は fixture の補助で作り、説明文と順序を確かめる。
 */

import { describe, expect, it } from 'vitest';
import {
  COPY,
  MISSING,
  countLine,
  indented,
  installLine,
  pullLine,
  pushLine,
} from '../sync.fixture.ts';
import { formatLines } from './index.ts';

const STARTER = '/tmp/origin';
const ROOT = '/tmp/local';

describe('formatLines', () => {
  it('(happy) 不足とコピー予定が混在する → 方向に続いてmissingとcopyの件数・明細が順に示される', () => {
    const missing = '.pi/b.ts';
    const rel = '.pi/a.ts';
    const lines = formatLines('pull', {
      starter: STARTER,
      root: ROOT,
      diff: { copy: [rel], missing: [missing] },
      install: null,
      run: false,
    });
    expect(lines[0]).toBe(pullLine(STARTER, ROOT));
    expect(lines[1]).toBe(`${countLine(MISSING, 1)} these patterns matched nothing in the source.`);
    expect(lines[2]).toBe(indented(missing));
    expect(lines[3]).toBe(
      `${countLine(COPY, 1)} these files are new or different and will be copied.`,
    );
    expect(lines[4]).toBe(indented(rel));
    expect(lines.at(-1)).toBe('not copied: sync stopped because some patterns matched nothing.');
  });

  it('(empty) 不足も差分もない → missingとcopyがnoneの表示で終わる', () => {
    const lines = formatLines('pull', {
      starter: STARTER,
      root: ROOT,
      diff: { copy: [], missing: [] },
      install: null,
      run: false,
    });
    expect(lines).toEqual([pullLine(STARTER, ROOT), 'missing: none', 'copy: none']);
  });

  it('(happy) プロダクトからスターターへ書き戻す → プロダクトからスターターへの向きが示される', () => {
    const lines = formatLines('push', {
      starter: STARTER,
      root: ROOT,
      diff: { copy: [], missing: [] },
      install: null,
      run: false,
    });
    expect(lines[0]).toBe(pushLine(ROOT, STARTER));
  });

  it('(boundary) 不足のない差分がある → dry-runのときだけ--runによる実行が案内される', () => {
    const base = {
      starter: STARTER,
      root: ROOT,
      diff: { copy: ['.pi/a.ts'], missing: [] },
      install: null,
    };
    expect(formatLines('pull', { ...base, run: false })).toContain('dry run. Add --run to copy.');
    expect(formatLines('pull', { ...base, run: true })).not.toContain(
      'dry run. Add --run to copy.',
    );
  });

  it('(happy) 不足により同期が中止された → コピー予定を実行しなかったことが分かる', () => {
    const lines = formatLines('pull', {
      starter: STARTER,
      root: ROOT,
      diff: { copy: ['.pi/a.ts'], missing: ['.pi/b.ts'] },
      install: null,
      run: true,
    });
    expect(lines).toContain('not copied: sync stopped because some patterns matched nothing.');
  });

  it('(happy) .pi/package.jsonに実行可能な差分がある → 同期先ルートでのpnpm installが案内される', () => {
    const lines = formatLines('pull', {
      starter: STARTER,
      root: ROOT,
      diff: { copy: ['.pi/package.json'], missing: [] },
      install: '.pi',
      run: false,
    });
    expect(lines[1]).toBe(installLine('.pi', ROOT));
  });

  it('(boundary) .pi/package.jsonがコピー予定にあるが対象の不足で同期が中止された → インストールを案内しない', () => {
    const lines = formatLines('pull', {
      starter: STARTER,
      root: ROOT,
      diff: { copy: ['.pi/package.json'], missing: ['.pi/missing.ts'] },
      install: '.pi',
      run: false,
    });
    expect(lines.join('\n')).not.toContain('pnpm install');
  });
});

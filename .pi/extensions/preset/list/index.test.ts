import { describe, expect, it } from 'vitest';
import { aCatalog, aModel, aPreset } from '../preset.fixture.ts';
import { buildRows, presetList, type Component, type ListRow } from './index.ts';

/** 判定の対象にするモデル */
const MODEL = aModel({ id: 'hy4-flash', provider: 'opencode-go' });

/** 一覧のテストが使うキー割り当て。入力はキーの id そのもの */
const KEYBINDINGS = { matches: (data: string, keybinding: string) => data === keybinding };

/** 一覧のテストが使う装飾。色を付けない */
const STYLE = {
  accent: (text: string) => text,
  dim: (text: string) => text,
  warning: (text: string) => text,
};

/**
 * 一覧の部品を 1 つ作る。
 * @param rows 並べる行
 * @returns 一覧の部品
 */
function listOf(rows: readonly ListRow[]): Component {
  return presetList({ rows, keybindings: KEYBINDINGS, style: STYLE, done: () => {} });
}

describe('buildRows', () => {
  it('(happy) 設定の順に並び、使えない行にだけ理由が付く', () => {
    const rows = buildRows(
      [
        aPreset({ name: 'one' }),
        aPreset({ name: 'two', model: 'other/hy4-flash:high' }),
        aPreset({ name: 'three', model: 'opencode-go/hy4-flash:ultra' }),
      ],
      aCatalog([MODEL]),
    );

    expect(rows.map((row) => row.name)).toEqual(['one', 'two', 'three']);
    expect(rows[0]?.content).toEqual({
      kind: 'target',
      provider: 'opencode-go',
      modelId: 'hy4-flash',
      effort: 'high',
    });
    expect(rows[0]?.reason).toBeUndefined();
    expect(rows[1]?.reason).toContain('other');
    expect(rows[2]?.content).toEqual({
      kind: 'unreadable',
      spec: 'opencode-go/hy4-flash:ultra',
    });
    expect(rows[2]?.reason).toContain('形式');
  });

  it('(error) 使えない理由 → 4 種類が区別でき、対象が分かる', () => {
    const rows = buildRows(
      [
        aPreset({ name: 'provider', model: 'other/hy4-flash:high' }),
        aPreset({ name: 'model', model: 'opencode-go/unknown:high' }),
        aPreset({ name: 'effort', model: 'opencode-go/hy4-flash:xhigh' }),
        aPreset({ name: 'auth', model: 'opencode-go/hy4-flash:high' }),
      ],
      aCatalog([MODEL], false),
    );

    const reasons = rows.map((row) => row.reason ?? '');
    expect(new Set(reasons).size).toBe(4);
    expect(reasons[0]).toContain('other');
    expect(reasons[1]).toContain('opencode-go/unknown');
    expect(reasons[2]).toContain('xhigh');
    expect(reasons[3]).toContain('opencode-go');
  });
});

describe('presetList', () => {
  it('(happy) 描く → 設定順の行と、使えない行の理由と、操作の案内が並ぶ', () => {
    const rows = buildRows(
      [aPreset({ name: 'one' }), aPreset({ name: 'two', model: 'other/hy4-flash:high' })],
      aCatalog([MODEL]),
    );

    const text = listOf(rows).render(60).join('\n');
    expect(text.indexOf('one')).toBeLessThan(text.indexOf('two'));
    expect(text).toContain('⚠');
    expect(text).toContain('other');
    expect(text).toContain('Enter 決定');
  });

  it('(happy) ↓ と ↑ → 選ぶ行が 1 つずつ動く', () => {
    const rows = buildRows(
      [aPreset({ name: 'one' }), aPreset({ name: 'two' }), aPreset({ name: 'three' })],
      aCatalog([MODEL]),
    );
    const list = listOf(rows);
    const selected = (): string => list.render(60).find((line) => line.includes('❯')) ?? '';

    expect(selected()).toContain('one');
    list.handleInput('tui.select.down');
    expect(selected()).toContain('two');
    list.handleInput('tui.select.up');
    expect(selected()).toContain('one');
  });

  it('(empty) 行が無い → その旨を出す', () => {
    expect(listOf([]).render(60).join('\n')).toContain('プリセットがありません');
  });
});

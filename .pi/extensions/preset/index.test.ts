import { describe, expect, it } from 'vitest';
import { wire } from './index.ts';
import { buildRows } from './list.ts';
import { aCatalog, aModel, aPort, aPreset, aRuntime, settingsText } from './preset.fixture.ts';
import { DEFAULT_SHORTCUT } from './settings.ts';

/** 判定の対象にするモデル */
const MODEL = aModel({ id: 'hy4-flash', provider: 'opencode-go' });

describe('wire', () => {
  it('(happy) shortcut が空 → /preset と既定のキーを登録する', () => {
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([aPreset()], '') });
    expect(fake.command?.name).toBe('preset');
    expect(fake.shortcuts.map((registered) => registered.shortcut)).toEqual([DEFAULT_SHORTCUT]);
  });

  it('(happy) 有効な別のキー → そのキーだけを登録する', () => {
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([aPreset()], 'ctrl+alt+p') });
    expect(fake.shortcuts.map((registered) => registered.shortcut)).toEqual(['ctrl+alt+p']);
  });

  it('(error) shortcut の形式が不正 → 既定のキーを登録し、開始時に警告する', () => {
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([aPreset()], 'ctrl+alt') });
    expect(fake.shortcuts.map((registered) => registered.shortcut)).toEqual([DEFAULT_SHORTCUT]);

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    fake.startSession(fakeRuntime.runtime);
    expect(fakeRuntime.notices).toEqual([
      { message: expect.stringContaining(DEFAULT_SHORTCUT), level: 'warning' },
    ]);
  });

  it('(error) 設定の JSON が壊れている → /preset は通知だけして開かない', async () => {
    const fake = aPort();
    wire(fake.port, { readText: () => '{' });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    await fake.command?.handler('', fakeRuntime.runtime);
    expect(fakeRuntime.notices).toEqual([
      { message: expect.stringContaining('JSON'), level: 'error' },
    ]);
    expect(fakeRuntime.opens).toEqual([]);
  });

  it('(happy) 既定のキーのハンドラを呼ぶ → 設定した一覧を開く', async () => {
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([aPreset()]) });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    await fake.shortcuts[0]?.handler(fakeRuntime.runtime);
    expect(fakeRuntime.opens).toHaveLength(1);
  });
});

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
      kind: 'preset',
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
});

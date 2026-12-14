import { describe, expect, it } from 'vitest';
import { wire } from './index.ts';
import { buildRows } from './list.ts';
import {
  aCatalog,
  aModel,
  aPort,
  aPreset,
  aRuntime,
  type FakePort,
  type FakeRuntime,
  settingsText,
} from './preset.fixture.ts';
import { DEFAULT_SHORTCUT } from './settings.ts';

/** 判定の対象にするモデル */
const MODEL = aModel({ id: 'hy4-flash', provider: 'opencode-go' });

/**
 * 既定のキーで一覧を開き、キーを順に流してから、ハンドラの終わりを待つ。
 * @param fake 偽の pi
 * @param fakeRuntime 偽の文脈
 * @param keys 流すキーの id
 */
async function play(
  fake: FakePort,
  fakeRuntime: FakeRuntime,
  keys: readonly string[],
): Promise<void> {
  const running = fake.shortcuts[0]?.handler(fakeRuntime.runtime);
  const list = fakeRuntime.opens[0];
  for (const key of keys) {
    list?.handleInput(key);
  }
  await running;
}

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
    await play(fake, fakeRuntime, ['tui.select.cancel']);
    expect(fakeRuntime.opens).toHaveLength(1);
  });
});

describe('確定', () => {
  it('(happy) 同じモデルの別エフォートを選ぶ → その組み合わせになる', async () => {
    const fake = aPort();
    wire(fake.port, {
      readText: () =>
        settingsText([
          aPreset({ name: 'low', model: 'opencode-go/hy4-flash:low' }),
          aPreset({ name: 'high', model: 'opencode-go/hy4-flash:high' }),
        ]),
    });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    await play(fake, fakeRuntime, ['tui.select.down', 'tui.select.confirm']);
    expect(fake.models.map((model) => model.id)).toEqual(['hy4-flash']);
    expect(fake.efforts).toEqual(['high']);
  });

  it('(happy) Esc → 何も変えない', async () => {
    const fake = aPort();
    wire(fake.port, {
      readText: () =>
        settingsText([
          aPreset({ name: 'low', model: 'opencode-go/hy4-flash:low' }),
          aPreset({ name: 'high', model: 'opencode-go/hy4-flash:high' }),
        ]),
    });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    await play(fake, fakeRuntime, ['tui.select.down', 'tui.select.cancel']);
    expect(fake.models).toEqual([]);
    expect(fake.efforts).toEqual([]);
  });

  it('(error) 使えない候補だけで Enter → 何も変えずに閉じる', async () => {
    const fake = aPort();
    wire(fake.port, {
      readText: () =>
        settingsText([
          aPreset({ name: 'unknown-provider', model: 'other/hy4-flash:high' }),
          aPreset({ name: 'broken', model: 'opencode-go/hy4-flash' }),
        ]),
    });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    await play(fake, fakeRuntime, ['tui.select.confirm', 'tui.select.cancel']);
    expect(fake.models).toEqual([]);
    expect(fake.efforts).toEqual([]);
  });

  it('(error) モデルの変更を拒否される → エフォートを変えない', async () => {
    const fake = aPort();
    fake.refuses(true);
    wire(fake.port, { readText: () => settingsText([aPreset()]) });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    await play(fake, fakeRuntime, ['tui.select.confirm']);
    expect(fake.models).toEqual([]);
    expect(fake.efforts).toEqual([]);
    expect(fakeRuntime.notices).toEqual([
      { message: expect.stringContaining('変更できませんでした'), level: 'error' },
    ]);
  });

  it('(error) 開いた後に対象のモデルが消える → モデルを変えない', async () => {
    const models = [MODEL, aModel({ id: 'other', provider: 'opencode-go' })];
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([aPreset()]) });

    const fakeRuntime = aRuntime(aCatalog(models));
    const running = fake.shortcuts[0]?.handler(fakeRuntime.runtime);
    models.splice(0, 1);
    fakeRuntime.opens[0]?.handleInput('tui.select.confirm');
    await running;

    expect(fake.models).toEqual([]);
    expect(fakeRuntime.notices).toEqual([
      { message: expect.stringContaining('見つかりません'), level: 'error' },
    ]);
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
});

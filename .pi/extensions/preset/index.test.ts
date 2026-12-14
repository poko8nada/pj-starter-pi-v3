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

  it('(happy) 修飾キーを 3 つ使う shortcut → そのキーを登録する', () => {
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([aPreset()], 'ctrl+shift+alt+p') });
    expect(fake.shortcuts.map((registered) => registered.shortcut)).toEqual(['ctrl+shift+alt+p']);
  });

  it('(error) 修飾キーの重複・未知・多すぎ → 既定のキーに戻す', () => {
    const written = ['ctrl+ctrl+m', 'ctrl+hyper+m', 'ctrl+shift+alt+super+ctrl+m'];
    const keys = written.map((shortcut) => {
      const fake = aPort();
      wire(fake.port, { readText: () => settingsText([aPreset()], shortcut) });
      return fake.shortcuts[0]?.shortcut;
    });
    expect(keys).toEqual([DEFAULT_SHORTCUT, DEFAULT_SHORTCUT, DEFAULT_SHORTCUT]);
  });

  it('(error) 設定の形が不正 → /preset は形の理由を通知する', async () => {
    const fake = aPort();
    wire(fake.port, { readText: () => JSON.stringify({ presets: [{ name: '', model: 'x' }] }) });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    await fake.command?.handler('', fakeRuntime.runtime);
    expect(fakeRuntime.notices).toEqual([
      { message: expect.stringContaining('形'), level: 'error' },
    ]);
    expect(fakeRuntime.opens).toEqual([]);
  });

  it('(error) 設定を読めない → /preset は読み取りの理由を通知する', async () => {
    const fake = aPort();
    wire(fake.port, {
      readText: () => {
        throw new Error('denied');
      },
    });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    await fake.command?.handler('', fakeRuntime.runtime);
    expect(fakeRuntime.notices).toEqual([
      { message: expect.stringContaining('読めません'), level: 'error' },
    ]);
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
    expect(fakeRuntime.notices).toHaveLength(1);
    expect(fakeRuntime.notices[0]?.level).toBe('error');
    expect(fakeRuntime.notices[0]?.message).toContain('変更できませんでした');
    expect(fakeRuntime.notices[0]?.message).toContain('opencode-go/hy4-flash');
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

describe('一覧', () => {
  it('(happy) 描く → 設定順の行と、使えない行の理由と、操作の案内が並ぶ', async () => {
    const fake = aPort();
    wire(fake.port, {
      readText: () =>
        settingsText([
          aPreset({ name: 'one' }),
          aPreset({ name: 'two', model: 'other/hy4-flash:high' }),
        ]),
    });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    const running = fake.shortcuts[0]?.handler(fakeRuntime.runtime);
    const list = fakeRuntime.opens[0];
    const text = list?.render(60).join('\n') ?? '';
    list?.handleInput('tui.select.cancel');
    await running;

    expect(text.indexOf('one')).toBeLessThan(text.indexOf('two'));
    expect(text).toContain('⚠');
    expect(text).toContain('other');
    expect(text).toContain('Esc');
  });

  it('(happy) ↓ と ↑ → 選ぶ行が 1 つずつ動く', async () => {
    const fake = aPort();
    wire(fake.port, {
      readText: () =>
        settingsText([
          aPreset({ name: 'one' }),
          aPreset({ name: 'two' }),
          aPreset({ name: 'three' }),
        ]),
    });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    const running = fake.shortcuts[0]?.handler(fakeRuntime.runtime);
    const list = fakeRuntime.opens[0];
    const selected = (): string => list?.render(60).find((line) => line.includes('❯')) ?? '';

    expect(selected()).toContain('one');
    list?.handleInput('tui.select.down');
    expect(selected()).toContain('two');
    list?.handleInput('tui.select.up');
    expect(selected()).toContain('one');
    list?.handleInput('tui.select.cancel');
    await running;
  });

  it('(empty) プリセットがない → その旨を出して閉じられる', async () => {
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([]) });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    const running = fake.shortcuts[0]?.handler(fakeRuntime.runtime);
    const list = fakeRuntime.opens[0];
    const text = list?.render(60).join('\n') ?? '';
    list?.handleInput('tui.select.down');
    list?.handleInput('tui.select.cancel');
    await running;

    expect(text).toContain('プリセットがありません');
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

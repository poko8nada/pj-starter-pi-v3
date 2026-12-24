import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import { wire } from './index.ts';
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
import { DEFAULT_SHORTCUT, settingsFileOf } from './settings/index.ts';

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

  it('(error) shortcut の形式が不正 → 既定の ctrl+alt+m を登録する', () => {
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([aPreset()], 'ctrl+alt') });
    expect(fake.shortcuts.map((registered) => registered.shortcut)).toEqual([DEFAULT_SHORTCUT]);
  });

  it('(error) 不正な shortcut が指定されている → セッション開始時に既定キーへ切り替える旨を警告する', () => {
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([aPreset()], 'ctrl+alt') });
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

  it('(error) 設定の形が不正 → /preset は形の理由を通知する', async () => {
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([aPreset({ name: '' })]) });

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

  it('(happy) 拡張と作業ディレクトリで preset.json の内容が異なる → 読み込んだ拡張側の候補が表示される', async () => {
    const extensionRoot = tempDir();
    const extensionModuleDir = join(extensionRoot, '.pi', 'extensions', 'preset');
    const extensionConfig = settingsFileOf(extensionModuleDir);
    mkdirSync(join(extensionRoot, '.pi', 'config'), { recursive: true });
    writeFileSync(
      extensionConfig,
      settingsText([aPreset({ name: 'extension', model: 'opencode-go/hy4-flash:low' })]),
    );
    const workRoot = tempDir();
    const workConfigDir = join(workRoot, '.pi', 'config');
    mkdirSync(workConfigDir, { recursive: true });
    writeFileSync(
      join(workConfigDir, 'preset.json'),
      settingsText([aPreset({ name: 'work', model: 'opencode-go/hy4-flash:high' })]),
    );
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(workRoot);
    try {
      const fake = aPort();
      wire(fake.port, { readText: () => readFileSync(extensionConfig, 'utf8') });
      await play(fake, aRuntime(aCatalog([MODEL])), ['tui.select.confirm']);
      expect(fake.efforts).toEqual(['low']);
    } finally {
      cwd.mockRestore();
    }
  });

  it('(happy) 拡張の読み込み後に preset.json を書き換える → 再読み込み後に初めて新しい候補が表示される', async () => {
    const dir = tempDir();
    const config = join(dir, 'preset.json');
    writeFileSync(
      config,
      settingsText([aPreset({ name: 'old', model: 'opencode-go/hy4-flash:low' })]),
    );
    const readText = () => readFileSync(config, 'utf8');
    const first = aPort();
    wire(first.port, { readText });
    writeFileSync(
      config,
      settingsText([aPreset({ name: 'new', model: 'opencode-go/hy4-flash:high' })]),
    );
    await play(first, aRuntime(aCatalog([MODEL])), ['tui.select.confirm']);
    expect(first.efforts).toEqual(['low']);
    const second = aPort();
    wire(second.port, { readText });
    await play(second, aRuntime(aCatalog([MODEL])), ['tui.select.confirm']);
    expect(second.efforts).toEqual(['high']);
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
  it('(error) 使えない候補だけで Enter → 確定せず、Esc で閉じる', async () => {
    const fake = aPort();
    wire(fake.port, {
      readText: () =>
        settingsText([
          aPreset({ name: 'unknown-provider', model: 'other/hy4-flash:high' }),
          aPreset({ name: 'broken', model: 'opencode-go/hy4-flash' }),
        ]),
    });

    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    const running = fake.shortcuts[0]?.handler(fakeRuntime.runtime);
    const list = fakeRuntime.opens[0];
    list?.handleInput('tui.select.confirm');
    expect(fakeRuntime.notices).toEqual([]);
    list?.handleInput('tui.select.cancel');
    await running;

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

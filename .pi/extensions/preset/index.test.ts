import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  discoverAndLoadExtensions,
  type Extension,
  type ExtensionShortcut,
  type LoadExtensionsResult,
} from '@earendil-works/pi-coding-agent';
import type { Api, Model } from '@earendil-works/pi-ai';
import type { KeyId } from '@earendil-works/pi-tui';
import { writeFile, writeJson } from '../../../tooling/test-support/file-tree.fixture.ts';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import { wire } from './index.ts';
import {
  aCatalog,
  aHost,
  aModel,
  aPort,
  aPreset,
  aRuntime,
  settingsText,
  type FakeHost,
  type FakePort,
} from './preset.fixture.ts';
import type { Component } from './list/index.ts';

/** 判定の対象にするモデル。reasoning ありなので off〜high に対応する */
const MODEL = aModel({ id: 'hy4-flash', provider: 'opencode-go' });

/** 2 つ目のプロバイダのモデル */
const OTHER_MODEL = aModel({ id: 'gpt-6.3-astra', provider: 'openai-codex' });

/** 偽の pi に登録された `/preset` を取り出す */
function commandOf(fake: FakePort): NonNullable<FakePort['command']> {
  const command = fake.command;
  if (command === undefined) {
    throw new Error('/preset が登録されていません');
  }
  return command;
}

/** 偽の pi に登録されたショートカットを取り出す */
function shortcutOf(fake: FakePort, key: KeyId): FakePort['shortcuts'][number] {
  const shortcut = fake.shortcuts.find((entry) => entry.shortcut === key);
  if (shortcut === undefined) {
    throw new Error(`ショートカット ${key} が登録されていません`);
  }
  return shortcut;
}

/** 最後に開かれた一覧を取り出す */
function lastComponent(opens: readonly Component[]): Component {
  const component = opens.at(-1);
  if (component === undefined) {
    throw new Error('一覧が開いていません');
  }
  return component;
}

/** 検出結果から 1 件だけの拡張を取り出す */
function soleExtension(result: LoadExtensionsResult): Extension {
  const extension = result.extensions[0];
  if (extension === undefined) {
    throw new Error('拡張が検出されませんでした');
  }
  return extension;
}

/** 実際に読み込んだ拡張に登録されたショートカットを取り出す */
function extensionShortcut(extension: Extension, key: KeyId): ExtensionShortcut {
  const shortcut = extension.shortcuts.get(key);
  if (shortcut === undefined) {
    throw new Error(`ショートカット ${key} が登録されていません`);
  }
  return shortcut;
}

/** 実際に読み込んだ拡張の session_start ハンドラを、偽のホストで呼ぶ */
async function startSession(extension: Extension, host: FakeHost): Promise<void> {
  const handlers = extension.handlers.get('session_start') ?? [];
  await Promise.all(handlers.map((handler) => handler(undefined, host.ctx)));
}

/** 実拡張のソースだけを、隔離した agentDir の拡張の保存場所へ写す */
function placeExtension(agentDir: string): void {
  const sourceDir = dirname(fileURLToPath(import.meta.url));
  for (const rel of ['index.ts', 'settings/index.ts', 'availability/index.ts', 'list/index.ts']) {
    const destination = join(agentDir, 'extensions', 'preset', rel);
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(join(sourceDir, rel), destination);
  }
}

/** 表示後に利用条件が変わる 5 つの原因を、確定時の振る舞い確認用に切り替える材料 */
interface FailureState {
  readonly models: Model<Api>[];
  readonly fake: FakePort;
  readonly target: Model<Api>;
  readonly revokeAuth: () => void;
}

/** 表示時には有効な行の利用条件を、確定までに変える操作 */
const FAILURE_CASES: readonly {
  readonly name: string;
  readonly expected: readonly string[];
  readonly arrange: (state: FailureState) => void;
}[] = [
  {
    name: '認証が失効する',
    expected: ['opencode-go', '認証'],
    arrange: (state) => {
      state.revokeAuth();
    },
  },
  {
    name: 'プロバイダの登録が解除される',
    expected: ['opencode-go', '登録'],
    arrange: (state) => {
      state.models.splice(0);
    },
  },
  {
    name: '対象モデルが居なくなる',
    expected: ['opencode-go/hy4-flash', '見つかりません'],
    arrange: (state) => {
      const at = state.models.indexOf(state.target);
      if (at >= 0) {
        state.models.splice(at, 1);
      }
    },
  },
  {
    name: '選択エフォートのサポートが終わる',
    expected: ['high', 'off'],
    arrange: (state) => {
      const at = state.models.indexOf(state.target);
      if (at >= 0) {
        state.models.splice(at, 1, aModel({ ...state.target, reasoning: false }));
      }
    },
  },
  {
    name: 'モデル変更が拒否される',
    expected: ['opencode-go/hy4-flash', '変更できませんでした'],
    arrange: (state) => {
      state.fake.refuses(true);
    },
  },
];

describe('一覧の選択と適用', () => {
  it('同名でエフォートだけが異なる候補を含む一覧を /preset で開き ↑ で末尾へ移って確定する → 設定順と名前を保ち選んだ行のプロバイダ・モデル・エフォートが反映される', async () => {
    const presets = [
      aPreset({ name: 'consult', model: 'opencode-go/hy4-flash:low' }),
      aPreset({ name: 'consult', model: 'opencode-go/hy4-flash:high' }),
      aPreset({ name: 'plan', model: 'openai-codex/gpt-6.3-astra:medium' }),
    ];
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText(presets, 'ctrl+shift+p') });
    const fakeRuntime = aRuntime(aCatalog([MODEL, OTHER_MODEL]));
    const running = Promise.resolve(commandOf(fake).handler('', fakeRuntime.runtime));
    const list = lastComponent(fakeRuntime.opens);
    const text = list.render(80).join('\n');

    const first = text.indexOf('consult');
    const second = text.indexOf('consult', first + 1);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThan(first);
    expect(text.indexOf('plan')).toBeGreaterThan(second);
    expect(text).toContain('low');
    expect(text).toContain('high');
    expect(text).toContain('medium');

    list.handleInput('tui.select.up');
    list.handleInput('tui.select.confirm');
    await running;

    expect(fake.models.map((model) => `${model.provider}/${model.id}`)).toEqual([
      'openai-codex/gpt-6.3-astra',
    ]);
    expect(fake.efforts).toEqual(['medium']);
    expect(fakeRuntime.notices).toEqual([]);
  });

  it('/preset と設定したキーから同じ一覧が開き、端の往復のあと通常の移動で確定する → 既定キーは登録されず取消では元のモデルとエフォートが保たれる', async () => {
    const catalog = aCatalog([MODEL]);
    const presets = [
      aPreset({ name: 'first', model: 'opencode-go/hy4-flash:low' }),
      aPreset({ name: 'second', model: 'opencode-go/hy4-flash:medium' }),
      aPreset({ name: 'third', model: 'opencode-go/hy4-flash:high' }),
    ];
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText(presets, 'ctrl+shift+p') });
    expect(fake.shortcuts.map((entry) => entry.shortcut)).toEqual(['ctrl+shift+p']);
    expect(fake.shortcuts.some((entry) => entry.shortcut === 'ctrl+alt+m')).toBe(false);

    const commandRuntime = aRuntime(catalog);
    const commandRunning = Promise.resolve(commandOf(fake).handler('', commandRuntime.runtime));
    const commandText = lastComponent(commandRuntime.opens).render(80).join('\n');
    lastComponent(commandRuntime.opens).handleInput('tui.select.cancel');
    await commandRunning;
    expect(commandText).toContain('first');
    expect(commandText).toContain('second');
    expect(commandText).toContain('third');

    const keyRuntime = aRuntime(catalog);
    const keyRunning = Promise.resolve(
      shortcutOf(fake, 'ctrl+shift+p').handler(keyRuntime.runtime),
    );
    const keyList = lastComponent(keyRuntime.opens);
    expect(keyList.render(80).join('\n')).toBe(commandText);
    for (let step = 0; step < presets.length; step += 1) {
      keyList.handleInput('tui.select.down');
    }
    keyList.handleInput('tui.select.cancel');
    await keyRunning;
    expect(fake.models).toEqual([]);
    expect(fake.efforts).toEqual([]);
    expect(keyRuntime.notices).toEqual([]);

    const wrapRuntime = aRuntime(catalog);
    const wrapRunning = Promise.resolve(commandOf(fake).handler('', wrapRuntime.runtime));
    const wrapList = lastComponent(wrapRuntime.opens);
    for (let step = 0; step < presets.length; step += 1) {
      wrapList.handleInput('tui.select.down');
    }
    wrapList.handleInput('tui.select.confirm');
    await wrapRunning;
    expect(fake.efforts).toEqual(['low']);

    const moveRuntime = aRuntime(catalog);
    const moveRunning = Promise.resolve(commandOf(fake).handler('', moveRuntime.runtime));
    const moveList = lastComponent(moveRuntime.opens);
    moveList.handleInput('tui.select.down');
    moveList.handleInput('tui.select.down');
    moveList.handleInput('tui.select.up');
    moveList.handleInput('tui.select.confirm');
    await moveRunning;
    expect(fake.efforts).toEqual(['low', 'medium']);
    expect(fake.models.map((model) => model.id)).toEqual(['hy4-flash', 'hy4-flash']);
  });

  it('形式不正・未登録プロバイダ・未知モデル・非対応エフォート・認証未設定の行と有効な行を表示し無効な行で Enter を押す → 全行と操作案内と各行の理由が残り有効な行だけを確定できる', async () => {
    const lockedModel = aModel({ id: 'locked-model', provider: 'locked' });
    const catalog = aCatalog([MODEL, lockedModel], (model) => model.provider !== 'locked');
    const presets = [
      aPreset({ name: 'broken-format', model: 'opencode-go/hy4-flash' }),
      aPreset({ name: 'no-provider', model: 'unlisted/flash:high' }),
      aPreset({ name: 'no-model', model: 'opencode-go/missing-model:high' }),
      aPreset({ name: 'no-effort', model: 'opencode-go/hy4-flash:max' }),
      aPreset({ name: 'no-auth', model: 'locked/locked-model:high' }),
      aPreset({ name: 'usable', model: 'opencode-go/hy4-flash:high' }),
    ];
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText(presets) });
    const fakeRuntime = aRuntime(catalog);
    let settled = false;
    const running = Promise.resolve(
      shortcutOf(fake, 'ctrl+alt+m').handler(fakeRuntime.runtime),
    ).finally(() => {
      settled = true;
    });
    const list = lastComponent(fakeRuntime.opens);
    const lines = list.render(120);
    const text = lines.join('\n');

    let from = 0;
    for (const preset of presets) {
      const at = text.indexOf(preset.name, from);
      expect(at).toBeGreaterThanOrEqual(from);
      from = at + preset.name.length;
    }
    expect(text).toContain('Enter');
    expect(text).toContain('Esc');

    const nameLines = (name: string): string[] => lines.filter((line) => line.includes(name));
    const reasonOf = (name: string): string => {
      const matching = nameLines(name);
      expect(matching).toHaveLength(2);
      return matching[1] ?? '';
    };

    expect(reasonOf('broken-format')).toContain('形式');
    expect(reasonOf('no-provider')).toContain('unlisted');
    expect(reasonOf('no-model')).toContain('missing-model');
    const effortReason = reasonOf('no-effort');
    expect(effortReason).toContain('max');
    for (const supported of ['off', 'minimal', 'low', 'medium', 'high']) {
      expect(effortReason).toContain(supported);
    }
    expect(reasonOf('no-auth')).toContain('locked');
    expect(nameLines('usable')).toHaveLength(1);

    list.handleInput('tui.select.confirm');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);
    expect(fakeRuntime.notices).toEqual([]);
    expect(fake.models).toEqual([]);
    expect(fake.efforts).toEqual([]);

    for (let step = 0; step < presets.length - 1; step += 1) {
      list.handleInput('tui.select.down');
    }
    list.handleInput('tui.select.confirm');
    await running;
    expect(fake.models.map((model) => `${model.provider}/${model.id}`)).toEqual([
      'opencode-go/hy4-flash',
    ]);
    expect(fake.efforts).toEqual(['high']);
    expect(fakeRuntime.notices).toEqual([]);
  });
});

describe('隔離環境での拡張検出と再読み込み', () => {
  it('作業側と別の設定を持つ隔離環境で実拡張を自動検出し設定を編集して再読み込みする → 旧候補から新候補へ切り替わり支援ファイルは読み込まれず既定キーも警告なく使える', async () => {
    const work = tempDir();
    const agentDir = tempDir();
    const repoConfig = join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'config',
      'preset.json',
    );
    const repoConfigBefore = readFileSync(repoConfig, 'utf8');

    placeExtension(agentDir);
    writeJson(work, join('.pi', 'config', 'preset.json'), {
      presets: [aPreset({ name: 'work-side', model: 'opencode-go/hy4-flash:medium' })],
    });
    writeFile(
      work,
      join('.pi', 'test-support', 'settings.fixture.ts'),
      "export default function (): void {\n  throw new Error('support file must not load');\n}\n",
    );
    writeJson(agentDir, join('config', 'preset.json'), {
      presets: [aPreset({ name: 'old-name', model: 'opencode-go/hy4-flash:low' })],
    });

    const before = await discoverAndLoadExtensions([], work, agentDir);
    expect(before.errors).toEqual([]);
    expect(before.extensions.map((extension) => relative(agentDir, extension.path))).toEqual([
      'extensions/preset/index.ts',
    ]);
    const beforeExtension = soleExtension(before);
    expect(beforeExtension.commands.has('preset')).toBe(true);
    expect([...beforeExtension.shortcuts.keys()]).toEqual(['ctrl+alt+m']);

    const catalog = aCatalog([MODEL]);
    const hostBefore = aHost(catalog);
    hostBefore.record(before.runtime);
    await startSession(beforeExtension, hostBefore);
    const beforeShortcut = extensionShortcut(beforeExtension, 'ctrl+alt+m');
    const beforeRunning = Promise.resolve(beforeShortcut.handler(hostBefore.ctx));
    const beforeList = lastComponent(hostBefore.opens);
    const beforeText = beforeList.render(120).join('\n');
    expect(beforeText).toContain('old-name');
    expect(beforeText).not.toContain('work-side');
    expect(beforeText).not.toContain('new-name');
    beforeList.handleInput('tui.select.cancel');
    await beforeRunning;
    expect(hostBefore.notices).toEqual([]);

    writeJson(agentDir, join('config', 'preset.json'), {
      shortcut: '',
      presets: [aPreset({ name: 'new-name', model: 'opencode-go/hy4-flash:high' })],
    });
    const editedRunning = Promise.resolve(beforeShortcut.handler(hostBefore.ctx));
    const editedList = lastComponent(hostBefore.opens);
    const editedText = editedList.render(120).join('\n');
    expect(editedText).toContain('old-name');
    expect(editedText).not.toContain('new-name');
    editedList.handleInput('tui.select.cancel');
    await editedRunning;

    const after = await discoverAndLoadExtensions([], work, agentDir);
    expect(after.errors).toEqual([]);
    expect(after.extensions.map((extension) => relative(agentDir, extension.path))).toEqual([
      'extensions/preset/index.ts',
    ]);
    const afterExtension = soleExtension(after);
    expect([...afterExtension.shortcuts.keys()]).toEqual(['ctrl+alt+m']);
    const hostAfter = aHost(catalog);
    hostAfter.record(after.runtime);
    await startSession(afterExtension, hostAfter);
    const afterShortcut = extensionShortcut(afterExtension, 'ctrl+alt+m');
    const afterRunning = Promise.resolve(afterShortcut.handler(hostAfter.ctx));
    const afterList = lastComponent(hostAfter.opens);
    const afterText = afterList.render(120).join('\n');
    expect(afterText).toContain('new-name');
    expect(afterText).not.toContain('old-name');
    expect(afterText).not.toContain('work-side');
    afterList.handleInput('tui.select.cancel');
    await afterRunning;
    expect(hostAfter.notices).toEqual([]);

    expect(readFileSync(repoConfig, 'utf8')).toBe(repoConfigBefore);
  });
});

describe('設定の読み込みと既定キー', () => {
  it('修飾キーが重複したショートカットでセッションを開始する → 既定キーへの切替を警告し ctrl+alt+m と /preset の双方で同じ一覧を開ける', async () => {
    const catalog = aCatalog([MODEL]);
    const presets = [
      aPreset({ name: 'first', model: 'opencode-go/hy4-flash:low' }),
      aPreset({ name: 'second', model: 'opencode-go/hy4-flash:medium' }),
      aPreset({ name: 'third', model: 'opencode-go/hy4-flash:high' }),
    ];
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText(presets, 'ctrl+ctrl+p') });
    expect(fake.shortcuts.map((entry) => entry.shortcut)).toEqual(['ctrl+alt+m']);

    const sessionRuntime = aRuntime(catalog);
    fake.startSession(sessionRuntime.runtime);
    expect(sessionRuntime.notices).toHaveLength(1);
    expect(sessionRuntime.notices[0]?.level).toBe('warning');
    expect(sessionRuntime.notices[0]?.message).toContain('ctrl+alt+m');

    const keyRuntime = aRuntime(catalog);
    const keyRunning = Promise.resolve(shortcutOf(fake, 'ctrl+alt+m').handler(keyRuntime.runtime));
    const keyList = lastComponent(keyRuntime.opens);
    const keyText = keyList.render(80).join('\n');
    keyList.handleInput('tui.select.cancel');
    await keyRunning;

    const commandRuntime = aRuntime(catalog);
    const commandRunning = Promise.resolve(commandOf(fake).handler('', commandRuntime.runtime));
    const commandList = lastComponent(commandRuntime.opens);
    const commandText = commandList.render(80).join('\n');
    commandList.handleInput('tui.select.cancel');
    await commandRunning;

    expect(keyText).toBe(commandText);
    expect(keyRuntime.notices).toEqual([]);
    expect(commandRuntime.notices).toEqual([]);
  });

  it.each([
    { name: '設定ファイルが無い', content: undefined, expected: ['読めません'] },
    { name: 'JSON が壊れている', content: '{', expected: ['JSON'] },
    { name: '名前が空', content: settingsText([aPreset({ name: '' })]), expected: ['形', 'name'] },
    { name: 'presets が無い', content: JSON.stringify({ shortcut: '' }), expected: ['形'] },
  ])(
    '$name 状態で /preset と既定キーから開く → 一覧を出さず理由を 1 件通知し設定は変わらない',
    async ({ content, expected }) => {
      const file = join(tempDir(), 'preset.json');
      if (content !== undefined) {
        writeFileSync(file, content);
      }
      const fake = aPort();
      wire(fake.port, { readText: () => readFileSync(file, 'utf8') });
      const catalog = aCatalog([MODEL]);

      const commandRuntime = aRuntime(catalog);
      await Promise.resolve(commandOf(fake).handler('', commandRuntime.runtime));
      expect(commandRuntime.opens).toEqual([]);
      expect(commandRuntime.notices).toHaveLength(1);
      expect(commandRuntime.notices[0]?.level).toBe('error');
      for (const token of expected) {
        expect(commandRuntime.notices[0]?.message).toContain(token);
      }

      const keyRuntime = aRuntime(catalog);
      await Promise.resolve(shortcutOf(fake, 'ctrl+alt+m').handler(keyRuntime.runtime));
      expect(keyRuntime.opens).toEqual([]);
      expect(keyRuntime.notices).toHaveLength(1);
      expect(keyRuntime.notices[0]?.level).toBe('error');
      for (const token of expected) {
        expect(keyRuntime.notices[0]?.message).toContain(token);
      }
      expect(keyRuntime.notices[0]?.message).toBe(commandRuntime.notices[0]?.message);

      if (content === undefined) {
        expect(existsSync(file)).toBe(false);
      } else {
        expect(readFileSync(file, 'utf8')).toBe(content);
      }
    },
  );
});

describe('確定時の利用条件の変化と空の一覧', () => {
  it.each(FAILURE_CASES)(
    '表示時に有効だった行を確定するまでに$name → 理由を通知し元のモデルとエフォートを保つ',
    async (failure) => {
      const target = MODEL;
      const other = aModel({ id: 'other-model', provider: 'opencode-go' });
      const models: Model<Api>[] = [target, other];
      let authorized = true;
      const catalog = aCatalog(models, () => authorized);
      const fake = aPort();
      wire(fake.port, {
        readText: () =>
          settingsText([aPreset({ name: 'preset-row', model: 'opencode-go/hy4-flash:high' })]),
      });
      const fakeRuntime = aRuntime(catalog);
      const running = Promise.resolve(shortcutOf(fake, 'ctrl+alt+m').handler(fakeRuntime.runtime));
      const list = lastComponent(fakeRuntime.opens);
      const before = list
        .render(120)
        .join('\n')
        .split('\n')
        .filter((line) => line.includes('preset-row'));
      expect(before).toHaveLength(1);

      failure.arrange({
        models,
        fake,
        target,
        revokeAuth: () => {
          authorized = false;
        },
      });
      list.handleInput('tui.select.confirm');
      await running;

      expect(fake.models).toEqual([]);
      expect(fake.efforts).toEqual([]);
      expect(fakeRuntime.notices).toHaveLength(1);
      expect(fakeRuntime.notices[0]?.level).toBe('error');
      for (const token of failure.expected) {
        expect(fakeRuntime.notices[0]?.message).toContain(token);
      }
    },
  );

  it('presets が空の一覧で Enter のあと Esc を押す → 空であることを示し適用も変更もせず閉じる', async () => {
    const fake = aPort();
    wire(fake.port, { readText: () => settingsText([]) });
    const fakeRuntime = aRuntime(aCatalog([MODEL]));
    let settled = false;
    const running = Promise.resolve(
      shortcutOf(fake, 'ctrl+alt+m').handler(fakeRuntime.runtime),
    ).finally(() => {
      settled = true;
    });
    const list = lastComponent(fakeRuntime.opens);
    expect(list.render(80).join('\n')).toMatch(/プリセット.*ありません/);

    list.handleInput('tui.select.confirm');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);
    expect(fake.models).toEqual([]);
    expect(fake.efforts).toEqual([]);
    expect(fakeRuntime.notices).toEqual([]);

    list.handleInput('tui.select.cancel');
    await running;
    expect(fake.models).toEqual([]);
    expect(fake.efforts).toEqual([]);
    expect(fakeRuntime.notices).toEqual([]);
  });
});

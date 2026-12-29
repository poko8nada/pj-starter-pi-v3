/**
 * テストが使う、pi とその文脈の代わり。
 *
 * モデルとモデル登録情報、コマンドとキーの登録先、一覧を出す文脈を、テストごとに作る。
 * 本物の `ModelRegistry` の代わりに、判定が読む 3 つを持つ。
 * 実拡張を自動検出して動かすテストでは、偽の `ExtensionContext` と runtime の適用結果の記録を使う。
 */

import type { ExtensionCommandContext, ExtensionRuntime } from '@earendil-works/pi-coding-agent';
import type { Api, Model } from '@earendil-works/pi-ai';
import type { KeyId } from '@earendil-works/pi-tui';
import type { Effort, ModelCatalog } from './availability/index.ts';
import type { PresetPort, PresetRuntime } from './index.ts';
import type { Component, Keybindings, ListRow, Style } from './list/index.ts';
import type { Preset } from './settings/index.ts';

/** 変えたい所だけ渡して、モデルを 1 つ作る */
export function aModel(overrides: Partial<Model<Api>> = {}): Model<Api> {
  return {
    id: 'model',
    name: 'Model',
    api: 'openai-completions',
    provider: 'provider',
    baseUrl: 'https://example.test',
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    reasoning: true,
    contextWindow: 128000,
    maxTokens: 8192,
    ...overrides,
  };
}

/**
 * 登録済みのモデルから、判定に使う登録情報を作る。
 * @param models 登録されているモデル。プロバイダの一覧もここから作る
 * @param authorizes 認証が設定されているか。モデルごとに変えるなら関数を渡す
 * @returns 本物の `ModelRegistry` のうち、判定が読む 3 つ
 */
export function aCatalog(
  models: readonly Model<Api>[],
  authorizes: boolean | ((model: Model<Api>) => boolean) = true,
): ModelCatalog {
  const authorized = typeof authorizes === 'function' ? authorizes : () => authorizes;
  return {
    hasProvider: (provider) => models.some((model) => model.provider === provider),
    find: (provider, modelId) =>
      models.find((model) => model.provider === provider && model.id === modelId),
    hasConfiguredAuth: (model) => authorized(model),
  };
}

/** 一覧に出す 1 件のプリセット */
export function aPreset(overrides: Partial<Preset> = {}): Preset {
  return { name: '軽い相談', model: 'opencode-go/hy4-flash:high', ...overrides };
}

/**
 * 設定の本文にする。
 * @param presets 並べるプリセット
 * @param shortcut キーの指定。undefined なら書かない
 * @returns `preset.json` の本文
 */
export function settingsText(presets: readonly Preset[], shortcut?: string): string {
  return JSON.stringify(shortcut === undefined ? { presets } : { shortcut, presets });
}

/** 登録されたコマンド */
interface RegisteredCommand {
  readonly name: string;
  readonly handler: (args: string, runtime: PresetRuntime) => Promise<void> | void;
}

/** 登録されたショートカット */
interface RegisteredShortcut {
  readonly shortcut: KeyId;
  readonly handler: (runtime: PresetRuntime) => Promise<void> | void;
}

/** 偽の pi。登録されたものと、セッション開始のハンドラを覚える */
export interface FakePort {
  readonly port: PresetPort;
  /** 登録された `/preset`。登録されていなければ undefined */
  readonly command: RegisteredCommand | undefined;
  /** 登録されたショートカット（登録順） */
  readonly shortcuts: readonly RegisteredShortcut[];
  /** session_start のハンドラを、渡した runtime で呼ぶ */
  readonly startSession: (runtime: PresetRuntime) => void;
  /** setModel に渡したモデル（呼んだ順） */
  readonly models: readonly Model<Api>[];
  /** setThinkingLevel に渡したエフォート（呼んだ順） */
  readonly efforts: readonly Effort[];
  /** setModel を拒否させる */
  readonly refuses: (value: boolean) => void;
}

/** 偽の pi を作る */
export function aPort(): FakePort {
  let command: RegisteredCommand | undefined;
  let refuses = false;
  const shortcuts: RegisteredShortcut[] = [];
  const starts: ((runtime: PresetRuntime) => void)[] = [];
  const models: Model<Api>[] = [];
  const efforts: Effort[] = [];
  const port: PresetPort = {
    registerCommand: (name, options) => {
      command = { name, handler: options.handler };
    },
    registerShortcut: (shortcut, options) => {
      shortcuts.push({ shortcut, handler: options.handler });
    },
    onSessionStart: (handler) => {
      starts.push(handler);
    },
    setModel: async (model) => {
      if (refuses) {
        return false;
      }
      models.push(model);
      return true;
    },
    setThinkingLevel: (level) => {
      efforts.push(level);
    },
  };
  return {
    port,
    get command() {
      return command;
    },
    shortcuts,
    startSession: (runtime) => {
      for (const start of starts) {
        start(runtime);
      }
    },
    models,
    efforts,
    refuses: (value) => {
      refuses = value;
    },
  };
}

/** 一覧のテストが使うキー割り当て。入力はキーの id そのもの */
export const KEYBINDINGS: Keybindings = { matches: (data, keybinding) => data === keybinding };

/** 一覧のテストが使う装飾。色を付けない */
export const STYLE: Style = {
  accent: (text) => text,
  dim: (text) => text,
  warning: (text) => text,
};

/** 通知 1 件 */
export interface FakeNotice {
  readonly message: string;
  readonly level: 'info' | 'warning' | 'error' | undefined;
}

/** 偽の文脈。通知と、開いた一覧を覚える */
export interface FakeRuntime {
  readonly runtime: PresetRuntime;
  readonly notices: readonly FakeNotice[];
  /** 開かれた一覧。開いた順 */
  readonly opens: readonly Component[];
}

/**
 * 偽の文脈を作る。
 * @param catalog 判定に使うモデル登録情報
 * @returns 偽の文脈と、その観測結果
 */
export function aRuntime(catalog: ModelCatalog): FakeRuntime {
  const notices: FakeNotice[] = [];
  const opens: Component[] = [];
  const runtime: PresetRuntime = {
    catalog,
    notify: (message, level) => {
      notices.push({ message, level });
    },
    choose: (factory) =>
      new Promise<ListRow | undefined>((resolve) => {
        opens.push(
          factory(KEYBINDINGS, STYLE, (chosen) => {
            resolve(chosen);
          }),
        );
      }),
  };
  return { runtime, notices, opens };
}

/** 偽のテーマ。一覧は `fg` で色を付けるだけなので、文字をそのまま返す */
const HOST_THEME = { fg: (_color: string, text: string): string => text };

/** 偽の文脈が受ける一覧の組み立て */
type HostFactory<T> = (
  tui: unknown,
  theme: typeof HOST_THEME,
  keybindings: Keybindings,
  done: (result: T) => void,
) => Component;

/** 実拡張を動かすときの偽のホスト */
export interface FakeHost {
  /** 拡張のハンドラへ渡す文脈 */
  readonly ctx: ExtensionCommandContext;
  readonly notices: readonly FakeNotice[];
  /** 開かれた一覧。開いた順 */
  readonly opens: readonly Component[];
  /** setModel に渡したモデル（呼んだ順） */
  readonly models: readonly Model<Api>[];
  /** setThinkingLevel に渡したエフォート（呼んだ順） */
  readonly efforts: readonly Effort[];
  /** setModel を拒否させる */
  readonly refuses: (value: boolean) => void;
  /** 拡張の runtime に、適用結果を記録する振る舞いを差し込む */
  readonly record: (runtime: ExtensionRuntime) => void;
}

/**
 * 実際に読み込んだ拡張を動かす、偽のホストを作る。
 * @param catalog 判定に使うモデル登録情報
 * @returns 偽の文脈と、その観測結果
 */
export function aHost(catalog: ModelCatalog): FakeHost {
  const notices: FakeNotice[] = [];
  const opens: Component[] = [];
  const models: Model<Api>[] = [];
  const efforts: Effort[] = [];
  let refuses = false;
  const impl = {
    modelRegistry: {
      getProvider: (provider: string) => (catalog.hasProvider(provider) ? {} : undefined),
      find: (provider: string, modelId: string) => catalog.find(provider, modelId),
      hasConfiguredAuth: (model: Model<Api>) => catalog.hasConfiguredAuth(model),
    },
    ui: {
      notify: (message: string, level?: 'info' | 'warning' | 'error') => {
        notices.push({ message, level });
      },
      custom: <T>(factory: HostFactory<T>): Promise<T> =>
        new Promise<T>((resolve) => {
          opens.push(factory(undefined, HOST_THEME, KEYBINDINGS, resolve));
        }),
    },
  };
  // Reason: ExtensionCommandContext のうち、preset 拡張が runtimeOf で読む modelRegistry と ui だけを満たす偽物を渡す
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const ctx = impl as unknown as ExtensionCommandContext;
  return {
    ctx,
    notices,
    opens,
    models,
    efforts,
    refuses: (value) => {
      refuses = value;
    },
    record: (runtime) => {
      runtime.setModel = async (model) => {
        if (refuses) {
          return false;
        }
        models.push(model);
        return true;
      };
      runtime.setThinkingLevel = (level) => {
        efforts.push(level);
      };
    },
  };
}

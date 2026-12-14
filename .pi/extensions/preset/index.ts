/**
 * preset 拡張の入口。
 *
 * 拡張の直下の `settings.json` を読み、`/preset` とショートカットに一覧を結び付ける。
 * 設定が読めないときは通知だけして一覧を開かない。`shortcut` の形式が不正なときは既定のキーへ戻し、
 * 記録した警告をセッションの開始時に出す（読み込み時にはまだ UI がないため）。
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI, ExtensionContext, Theme } from '@earendil-works/pi-coding-agent';
import type { Api, Model } from '@earendil-works/pi-ai';
import type { KeyId } from '@earendil-works/pi-tui';
import { judge, type Effort, type ModelCatalog, type Target } from './availability/index.ts';
import {
  buildRows,
  describeReason,
  presetList,
  type Component,
  type Keybindings,
  type ListRow,
  type Style,
} from './list/index.ts';
import {
  DEFAULT_SHORTCUT,
  describeFailure,
  readSettings,
  readShortcut,
  type Preset,
  type SettingsFailure,
} from './settings/index.ts';

/** 拡張のルート。`settings.json` はここに置く */
const EXTENSION_DIR = dirname(fileURLToPath(import.meta.url));

/** `settings.json` の場所 */
const SETTINGS_FILE = join(EXTENSION_DIR, 'settings.json');

/** `/preset` の説明。ショートカットにも同じ説明を付ける */
const DESCRIPTION = 'プロバイダ・モデル・エフォートのプリセットを選ぶ';

/** 一覧を作る部品。`ctx.ui` に渡す前に runtime が組み立てる */
export type ListFactory = (
  keybindings: Keybindings,
  style: Style,
  done: (chosen: ListRow | undefined) => void,
) => Component;

/** ハンドラが pi の文脈から使うもの。テストは偽物を渡す */
export interface PresetRuntime {
  readonly catalog: ModelCatalog;
  readonly notify: (message: string, level: 'info' | 'warning' | 'error') => void;
  /** 一覧を出し、閉じられるまで待つ。確定なら選んだ行、キャンセルなら undefined */
  readonly choose: (factory: ListFactory) => Promise<ListRow | undefined>;
}

/** 拡張が pi に求めるもの。テストは偽物を渡す */
export interface PresetPort {
  readonly registerCommand: (
    name: string,
    options: {
      readonly description: string;
      readonly handler: (args: string, runtime: PresetRuntime) => Promise<void> | void;
    },
  ) => void;
  readonly registerShortcut: (
    shortcut: KeyId,
    options: {
      readonly description: string;
      readonly handler: (runtime: PresetRuntime) => Promise<void> | void;
    },
  ) => void;
  /** セッションが始まったときに呼ぶ。警告を出す場所としてだけ使う */
  readonly onSessionStart: (handler: (runtime: PresetRuntime) => void) => void;
  /** モデルを変える。認証が未設定なら false を返す */
  readonly setModel: (model: Model<Api>) => Promise<boolean>;
  /** エフォートを変える */
  readonly setThinkingLevel: (level: Effort) => void;
}

/** 配線に要る材料 */
export interface PresetDeps {
  /** `settings.json` の本文を読む。読めなければ例外を投げてよい */
  readonly readText: () => string;
}

/** pi が読み込む入口 */
export default function presetExtension(pi: ExtensionAPI): void {
  wire(portOf(pi), { readText: () => readFileSync(SETTINGS_FILE, 'utf8') });
}

/**
 * 拡張の働きを配線する。
 * @param port pi に登録する窓口
 * @param deps 設定の読み先
 */
export function wire(port: PresetPort, deps: PresetDeps): void {
  const read = load(deps.readText);
  if (read.kind === 'failure') {
    register(port, DEFAULT_SHORTCUT, {
      presets: [],
      report: `preset: ${describeFailure(read.failure)}`,
    });
    return;
  }
  const shortcut = readShortcut(read.settings.shortcut);
  if (shortcut.kind === 'fallback') {
    const warning = `preset: shortcut の形式が不正です（${shortcut.written}）。${DEFAULT_SHORTCUT} を使います。`;
    port.onSessionStart((runtime) => {
      runtime.notify(warning, 'warning');
    });
  }
  register(port, shortcut.shortcut, { presets: read.settings.presets, report: undefined });
}

/** 一覧を開く導線 */
interface RegisterInput {
  /** 設定の順に並べるプリセット */
  readonly presets: readonly Preset[];
  /** 一覧の代わりに伝える文。あるときは一覧を開かない */
  readonly report: string | undefined;
}

/**
 * `/preset` とショートカットを登録する。どちらも同じ一覧を開く。
 * @param port pi に登録する窓口
 * @param shortcut 一覧を開くキー
 * @param input 並べるプリセットと、開かない場合の文
 */
function register(port: PresetPort, shortcut: KeyId, input: RegisterInput): void {
  const open = async (runtime: PresetRuntime): Promise<void> => {
    if (input.report !== undefined) {
      runtime.notify(input.report, 'error');
      return;
    }
    const rows = buildRows(input.presets, runtime.catalog);
    const chosen = await runtime.choose((keybindings, style, done) =>
      presetList({ rows, keybindings, style, done }),
    );
    if (chosen === undefined) {
      return;
    }
    await apply(port, runtime, chosen.content);
  };
  port.registerCommand('preset', {
    description: DESCRIPTION,
    handler: (_args, runtime) => open(runtime),
  });
  port.registerShortcut(shortcut, {
    description: DESCRIPTION,
    handler: (runtime) => open(runtime),
  });
}

/**
 * 一覧で選んだ 1 件を適用する。確定時にモデル・エフォート・認証を確かめ直す。
 * @param port pi に登録する窓口
 * @param runtime ハンドラが使う文脈
 * @param content 選んだ行の設定値
 */
async function apply(port: PresetPort, runtime: PresetRuntime, content: Target): Promise<void> {
  if (content.kind === 'unreadable') {
    runtime.notify(`preset: ${describeReason({ kind: 'format', spec: content.spec })}`, 'error');
    return;
  }
  const availability = judge(content, runtime.catalog);
  if (availability.kind === 'unavailable') {
    runtime.notify(`preset: ${describeReason(availability.reason)}`, 'error');
    return;
  }
  if (!(await port.setModel(availability.model))) {
    const at = `${content.provider}/${content.modelId}`;
    runtime.notify(`preset: モデルを変更できませんでした（${at}）`, 'error');
    return;
  }
  port.setThinkingLevel(content.effort);
}

/**
 * 設定を読む。読めない場合も理由として返す。
 * @param readText `settings.json` の本文を読む
 * @returns 設定、または読めなかった理由
 */
function load(readText: () => string): ReturnType<typeof readSettings> {
  let text: string;
  try {
    text = readText();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const failure: SettingsFailure = { kind: 'unreadable', detail };
    return { kind: 'failure', failure };
  }
  return readSettings(text);
}

/**
 * pi の公開 API を、`wire()` が使う形に合わせる。
 * @param pi 拡張が受け取る API
 * @returns 狭い窓口
 */
function portOf(pi: ExtensionAPI): PresetPort {
  return {
    registerCommand: (name, options) => {
      pi.registerCommand(name, {
        description: options.description,
        handler: async (args, ctx) => {
          await options.handler(args, runtimeOf(ctx));
        },
      });
    },
    registerShortcut: (shortcut, options) => {
      pi.registerShortcut(shortcut, {
        description: options.description,
        handler: async (ctx) => {
          await options.handler(runtimeOf(ctx));
        },
      });
    },
    onSessionStart: (handler) => {
      pi.on('session_start', (_event, ctx) => {
        handler(runtimeOf(ctx));
      });
    },
    setModel: (model) => pi.setModel(model),
    setThinkingLevel: (level) => {
      pi.setThinkingLevel(level);
    },
  };
}

/**
 * pi の文脈を、ハンドラが使う形に合わせる。
 * @param ctx ハンドラが受け取る文脈
 * @returns 狭い文脈
 */
function runtimeOf(ctx: ExtensionContext): PresetRuntime {
  return {
    catalog: {
      hasProvider: (provider) => ctx.modelRegistry.getProvider(provider) !== undefined,
      find: (provider, modelId) => ctx.modelRegistry.find(provider, modelId),
      hasConfiguredAuth: (model) => ctx.modelRegistry.hasConfiguredAuth(model),
    },
    notify: (message, level) => {
      ctx.ui.notify(message, level);
    },
    choose: (factory) =>
      ctx.ui.custom<ListRow | undefined>((_tui, theme, keybindings, done) =>
        factory(keybindings, styleOf(theme), done),
      ),
  };
}

/**
 * テーマを、一覧が使う装飾に合わせる。
 * @param theme いまのテーマ
 * @returns 狭い装飾
 */
function styleOf(theme: Theme): Style {
  return {
    accent: (text) => theme.fg('accent', text),
    dim: (text) => theme.fg('dim', text),
    warning: (text) => theme.fg('warning', text),
  };
}

export type { ListRow };

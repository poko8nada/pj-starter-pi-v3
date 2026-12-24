/**
 * `.pi/config/preset.json` の読み込みと、`shortcut` の検証。
 *
 * 設定は `.pi/config/` に置く。壊れていれば理由を返し、通知するかどうかは呼び出し側が決める。
 * `shortcut` の形は pi のキー指定に合わせ、修飾キーは ctrl / shift / alt / super、
 * キーは a-z と 0-9 に限る。空文字と未指定は既定のキーになる。
 */

import { join } from 'node:path';
import type { KeyId } from '@earendil-works/pi-tui';
import { Type, type Static } from 'typebox';
import { Check, Errors } from 'typebox/value';

/** 拡張のルートから `.pi/config/preset.json` のパスを返す */
export function settingsFileOf(extensionDir: string): string {
  return join(extensionDir, '..', '..', 'config', 'preset.json');
}

/** 既定のショートカット */
export const DEFAULT_SHORTCUT: KeyId = 'ctrl+alt+m';

/** pi が修飾キーとして扱う語 */
const MODIFIERS: readonly string[] = ['ctrl', 'shift', 'alt', 'super'];

/** pi のキーとして扱う 1 文字 */
const KEY = /^[a-z0-9]$/;

const PresetSchema = Type.Object({
  /** 一覧に出す名前。同じ設定を 2 度登録できるよう、重複は許す */
  name: Type.String({ minLength: 1 }),
  /** `プロバイダ/モデル:エフォート` */
  model: Type.String({ minLength: 1 }),
});

const SettingsSchema = Type.Object({
  /** 一覧を開くキー。空または未指定なら既定を使う */
  shortcut: Type.Optional(Type.String()),
  /** 一覧に出す順 */
  presets: Type.Array(PresetSchema),
});

export type Preset = Static<typeof PresetSchema>;
export type Settings = Static<typeof SettingsSchema>;

/** 設定を読めなかった理由 */
export type SettingsFailure =
  | { readonly kind: 'invalid-json' }
  | { readonly kind: 'bad-shape'; readonly detail: string }
  | { readonly kind: 'unreadable'; readonly detail: string };

/** 設定を読んだ結果 */
export type SettingsRead =
  | { readonly kind: 'settings'; readonly settings: Settings }
  | { readonly kind: 'failure'; readonly failure: SettingsFailure };

/** `shortcut` を読んだ結果。使えない形なら既定へ戻す */
export type ShortcutRead =
  | { readonly kind: 'shortcut'; readonly shortcut: KeyId }
  | { readonly kind: 'fallback'; readonly written: string; readonly shortcut: KeyId };

/**
 * 設定の本文を読む。
 * @param text `preset.json` の本文
 * @returns 読めたら設定、読めなければ理由
 */
export function readSettings(text: string): SettingsRead {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return { kind: 'failure', failure: { kind: 'invalid-json' } };
  }
  if (!Check(SettingsSchema, document)) {
    const first = Errors(SettingsSchema, document)[0];
    const at =
      first === undefined ? '' : first.instancePath.replace(/^\//, '').replaceAll('/', '.');
    return {
      kind: 'failure',
      failure: {
        kind: 'bad-shape',
        detail: `${at === '' ? 'settings' : at} ${first?.message ?? ''}`.trim(),
      },
    };
  }
  return { kind: 'settings', settings: document };
}

/**
 * キーの指定を検証する。
 * @param written 設定に書かれた `shortcut`
 * @returns 指定されたキー、または既定へ戻したキー
 */
export function readShortcut(written: string | undefined): ShortcutRead {
  if (written === undefined || written === '') {
    return { kind: 'shortcut', shortcut: DEFAULT_SHORTCUT };
  }
  if (!isShortcut(written)) {
    return { kind: 'fallback', written, shortcut: DEFAULT_SHORTCUT };
  }
  return { kind: 'shortcut', shortcut: written };
}

/** 設定の誤りの見出し。union の種類が増えれば、ここで埋めるまで型が通らない */
const FAILURE_TEXT: { readonly [K in SettingsFailure['kind']]: string } = {
  'invalid-json': '設定ファイルの JSON が壊れています',
  'bad-shape': '設定ファイルの形が不正です',
  unreadable: '設定ファイルを読めません',
};

/**
 * 設定の誤りを 1 行にする。
 * @param failure 読めなかった理由
 * @returns 通知に出す文
 */
export function describeFailure(failure: SettingsFailure): string {
  if (failure.kind === 'invalid-json') {
    return FAILURE_TEXT[failure.kind];
  }
  return `${FAILURE_TEXT[failure.kind]}（${failure.detail}）`;
}

/**
 * pi のキー指定として使えるか。
 * @param text 設定に書かれた語
 * @returns pi のキー指定なら true
 */
function isShortcut(text: string): text is KeyId {
  const parts = text.split('+');
  const key = parts.at(-1);
  if (key === undefined || !KEY.test(key)) {
    return false;
  }
  const modifiers = parts.slice(0, -1);
  if (modifiers.length === 0 || modifiers.length > MODIFIERS.length) {
    return false;
  }
  if (new Set(modifiers).size !== modifiers.length) {
    return false;
  }
  return modifiers.every((modifier) => MODIFIERS.includes(modifier));
}

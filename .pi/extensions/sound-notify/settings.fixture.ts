/**
 * sound-notify の設定の値を組み立てる fixture である。
 *
 * 何をする物か
 * - `aSettings()` は、設定として通る値を作り、渡された欄だけを差し替える。
 * - `aSettingsText()` は、その値を `settings.json` の文面にする。
 *
 * どう呼ぶか
 * - `const settings = aSettings({ enabled: false });`
 * - `const text = aSettingsText({ sounds: { commit: 'Basso' } });`
 *
 * テストの外から呼ぶと
 * - ファイルもディレクトリも作らない。値を返すだけで、止まらない。
 */

import { defaultSettings, type Settings } from './settings/schema.ts';

/** 設定の一部だけを差し替える。 */
export type SettingsOverride = {
  readonly enabled?: boolean;
  readonly notifications?: boolean;
  readonly sounds?: Partial<Settings['sounds']>;
};

/** 設定を作る。渡さなかった欄は既定のままにする。 */
export function aSettings(overrides: SettingsOverride = {}): Settings {
  const base = defaultSettings();
  return {
    enabled: overrides.enabled ?? base.enabled,
    notifications: overrides.notifications ?? base.notifications,
    sounds: { ...base.sounds, ...overrides.sounds },
  };
}

/** 設定を `settings.json` の文面にする。 */
export function aSettingsText(overrides: SettingsOverride = {}): string {
  return JSON.stringify(aSettings(overrides));
}

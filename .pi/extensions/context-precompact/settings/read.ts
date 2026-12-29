/**
 * `.pi/config/context-precompact.json` を読み込む。なければ既定値を返し、読めない場合と壊れている場合は broken を返す。
 *
 * 呼ぶたびにファイルを読み、入口も毎回読み直す。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defaultSettings, parseSettings, type SettingsRead } from './schema.ts';

export const SETTINGS_FILE = 'context-precompact.json';

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

export type WriteEnabledResult =
  | { readonly kind: 'ok' }
  | { readonly kind: 'broken'; readonly reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 文書をファイルへ書き、失敗を broken に変換する。 */
function writeDocument(file: string, document: unknown): WriteEnabledResult {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    return { kind: 'ok' };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      kind: 'broken',
      reason: `context-precompact settings: could not write ${file} (${detail})`,
    };
  }
}

/** `<dir>/context-precompact.json` を読む。なければ既定値を返す。 */
export function readSettings(dir: string): SettingsRead {
  const file = join(dir, SETTINGS_FILE);
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return { kind: 'ok', settings: defaultSettings() };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return {
      kind: 'broken',
      reason: `context-precompact settings: could not read ${file} (${detail})`,
    };
  }
  return parseSettings(text);
}

/** `<dir>/context-precompact.json` の enabled だけを書き換える。壊れていれば書かずに broken を返す。 */
export function writeEnabled(dir: string, enabled: boolean): WriteEnabledResult {
  const file = join(dir, SETTINGS_FILE);
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return writeDocument(file, { enabled });
    }
    const detail = error instanceof Error ? error.message : String(error);
    return {
      kind: 'broken',
      reason: `context-precompact settings: could not read ${file} (${detail})`,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (parseError) {
    const detail = parseError instanceof Error ? parseError.message : String(parseError);
    return { kind: 'broken', reason: `context-precompact settings: not JSON (${detail})` };
  }
  if (!isRecord(parsed)) {
    return { kind: 'broken', reason: 'context-precompact settings: must be an object' };
  }
  const validated = parseSettings(text);
  if (validated.kind === 'broken') {
    return validated;
  }
  return writeDocument(file, { ...parsed, enabled });
}

// Mutator の実行基盤である。
// 設定に基づく対象判定と、検査の実行入口を提供する。
import { matchesGlob } from 'node:path';
import mutatorConfig, { excludedAreas } from '../../mutator.config.ts';

/** ファイルの検査上の分類である。 */
export type TargetClass = 'mutation' | 'reevaluation' | 'outside';

/** テスト・Fixture として再評価だけに使うファイルの判定である。 */
const TEST_OR_FIXTURE = /(^|\/)(__tests__|test)\/|\.(test|spec|fixture)\./;

/**
 * 設定に従い、ファイルを変異対象・再評価のみ・対象外に分類する。
 * @param file ルートからの相対パス
 * @param mode 検査のモード
 * @returns ファイルの分類
 */
export function classifyFile(file: string, mode: 'starter' | 'product'): TargetClass {
  const include = mutatorConfig.include;
  if (include !== undefined && !include.some((pattern) => matchesGlob(file, pattern))) {
    return 'outside';
  }
  if (excludedAreas(mode).some((pattern) => matchesGlob(file, pattern))) {
    return 'outside';
  }
  if (TEST_OR_FIXTURE.test(file)) {
    return 'reevaluation';
  }
  if (mutatorConfig.exclude?.some((pattern) => matchesGlob(file, pattern))) {
    return 'outside';
  }
  return 'mutation';
}

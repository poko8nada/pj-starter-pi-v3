/**
 * upgrade 専用 issue の種別と記録欄を扱う。
 */

import { hasHeading } from './heading.ts';

/** タイトルに続く種別マーカーの行。 */
const MARKER_LINES = ['', '<!-- issue-kind: upgrade -->'] as const;

/** タイトルと種別マーカーをつなぐ部分。 */
export const UPGRADE_TITLE_SUFFIX = `\n${MARKER_LINES.join('\n')}`;

/** 更新と、それに必要な改修の範囲。 */
export const UPGRADE_SCOPE = `- In:
  - <依存関係の更新内容> [<対応する成果条件の番号>]
  - <更新に必要な付随改修> [<対応する成果条件の番号>]
- Out:
  - <今回行わない変更とその理由>`;

/** 監査の判断とは別に全体の完了承認を記録する項目。 */
export const UPGRADE_CONFIRMATION = [
  '3. Owner approval:',
  '   - <検証結果への回答・残件・更新の有無にかかわらず完了を承認するか>',
] as const;

/** 候補と採用判断を調査の一部として残す欄。 */
export const UPGRADE_RESEARCH = `### Update Candidates

- Target: <対象と対象外のワークスペース、依存、判断の根拠>
- Ground: <任意確認の承認と結果、または未実施の理由>
- Update unit: <候補の ID と一緒に更新する依存、組み合わせの理由>
  - Versions: <宣言範囲・現在の解決値・候補・変更後の宣言範囲>
  - Eligibility: <公開日・採用条件・Node / pnpm / peer の互換性と出典>
  - Impact: <範囲内外・上流の変更・到達経路・出典>
  - Verification: <影響する Capability・守る挙動・確認方法>
  - Trial: <要否・更新前の基準と試行条件・結果・残る不明点>
  - Decision: <採用・見送り・追加調査、順序、理由、オーナーの確認>`;

const EXECUTION = `## Update Execution

### Todo <番号>

- Baseline: <検証済みコミット、対象、基準となる解決値と挙動>
- Changes: <実際の変更パス、宣言範囲と解決値、対象外への影響>
- Verification: <対象コミットまたは差分、コマンド・機能と結果、未確認の範囲>
- Decision: <変更や復元の理由、オーナーの確認と対応するコミット>`;

const AUDIT = `## Audit

- Run: <対象コミット、監査範囲、コマンド・出力・終了コード、完了または実行失敗>
- Advisory: <識別子、深刻度、対象パッケージ、依存経路、出典>
  - Status: <検出・修正済み・承認済み例外・未承認>
  - Decision: <選んだ対応、修正を許可された範囲、根拠とオーナーの判断>
  - Verification: <再監査・差分と検証結果、対応するコミット>
  - Reassessment: <例外の再評価時期・条件・担当、または対象外>`;

const PENDING = `## Pending

### Hold 1

- Reason: <保留理由と未解決事項>
- Previous stage: <保留前の状態と手順、再開先>
- Baseline: <最後の検証済みコミット、対象と復元の結果>
- Resume condition: <再開に必要な条件と次の作業>
- Revalidation: <再開時に変わった条件、やり直す調査・検証・合意、結果>`;

/**
 * タイトルとマーカーが占める行数を返す。本文中の引用は種別として扱わない。
 * @param body issue の本文
 * @returns upgrade 専用でなければ 0
 */
export function upgradeHeaderLength(body: string): number {
  const [title, ...marker] = body.split(/\r?\n/, 1 + MARKER_LINES.length);
  // 添字は undefined を含む型なので確認する（split は必ず 1 件以上返す）
  if (title === undefined) {
    return 0;
  }
  return title.startsWith('# ') && MARKER_LINES.every((line, index) => marker[index] === line)
    ? 1 + marker.length
    : 0;
}

/**
 * タイトル直後のマーカーから upgrade 専用 issue か判別する。
 * @param body issue の本文
 * @returns upgrade 専用なら true
 */
export function isUpgradeIssue(body: string): boolean {
  return upgradeHeaderLength(body) > 0;
}

/**
 * 作業の実績欄を追加する。
 * @param body issue の本文
 * @returns 既存の記録を保った本文
 */
export function addUpgradeExecution(body: string): string {
  return appendSection(body, EXECUTION);
}

/**
 * 通常のレビューとは別に監査欄を追加する。
 * @param body issue の本文
 * @returns 既存の記録を保った本文
 */
export function addUpgradeAudit(body: string): string {
  return appendSection(body, AUDIT);
}

/**
 * 最初の保留の記入欄を追加する。以降は本文を変えず、追記はスキルに任せる。
 * @param body issue の本文
 * @returns 既存の記録を保った本文
 */
export function addUpgradePending(body: string): string {
  return appendSection(body, PENDING);
}

/**
 * まだ存在しない記録欄を本文の末尾に追加する。
 * @param body issue の本文
 * @param section 見出しから始まる記録欄
 * @returns 既存の記録を保った本文
 */
function appendSection(body: string, section: string): string {
  const heading = section.split('\n', 1)[0];
  if (heading === undefined) {
    throw new Error('the section has no heading');
  }
  return hasHeading(body, heading) ? body : `${body.trimEnd()}\n\n${section}\n`;
}

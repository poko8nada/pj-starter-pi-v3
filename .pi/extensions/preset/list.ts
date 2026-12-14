/**
 * 一覧の組み立てと描画。
 *
 * 行は設定の順のまま作り、使えない行も残して理由を持たせる。確定できるかどうかは呼び出し側が決める。
 * 描画は枠の中に 1 行 1 件、使えない行の理由をまとめて下に出す。
 */

import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import {
  judge,
  readTarget,
  type ModelCatalog,
  type Target,
  type UnavailableReason,
} from './availability.ts';
import type { Preset } from './settings.ts';

/** 一覧に出す 1 件の設定値 */
export type RowContent =
  | {
      readonly kind: 'preset';
      readonly provider: string;
      readonly modelId: string;
      readonly effort: string;
    }
  | { readonly kind: 'unreadable'; readonly spec: string };

/** 一覧の 1 行 */
export interface ListRow {
  readonly name: string;
  readonly content: RowContent;
  /** 使えない理由。使えるなら undefined */
  readonly reason: string | undefined;
}

/** 一覧が読むキー割り当て */
export type KeybindingId = 'tui.select.up' | 'tui.select.down' | 'tui.select.cancel';

/** キー割り当ての照合。`ctx.ui.custom()` が渡す manager の一部 */
export interface Keybindings {
  readonly matches: (data: string, keybinding: KeybindingId) => boolean;
}

/** 文字の装飾。`theme` の一部 */
export interface Style {
  readonly accent: (text: string) => string;
  readonly dim: (text: string) => string;
  readonly warning: (text: string) => string;
}

/** 一覧の部品。`Component` のうち、ここが使う 3 つ */
export interface Component {
  readonly render: (width: number) => readonly string[];
  readonly handleInput: (data: string) => void;
  readonly invalidate: () => void;
}

/** 一覧の部品に渡すもの */
export interface PresetListInput {
  readonly rows: readonly ListRow[];
  readonly keybindings: Keybindings;
  readonly style: Style;
  /** 閉じたときに呼ぶ */
  readonly done: () => void;
}

/** 列の幅 */
interface ColumnWidths {
  readonly name: number;
  readonly provider: number;
  readonly modelId: number;
  readonly effort: number;
}

/**
 * 設定から一覧の行を作る。
 * @param presets 設定に並べた順
 * @param catalog pi のモデル登録情報
 * @returns 設定の順のまま作った行。使えない行も理由付きで残す
 */
export function buildRows(presets: readonly Preset[], catalog: ModelCatalog): readonly ListRow[] {
  return presets.map((preset) => {
    const target = readTarget(preset.model);
    const availability = judge(target, catalog);
    return {
      name: preset.name,
      content: contentOf(target, preset.model),
      reason: availability.kind === 'available' ? undefined : describeReason(availability.reason),
    };
  });
}

/** 使えない理由の見出し。union の種類が増えれば、ここで埋めるまで型が通らない */
const REASON_TEXT: { readonly [K in UnavailableReason['kind']]: string } = {
  format: '指定の形式が不正です（プロバイダ/モデル:エフォート）',
  provider: 'プロバイダが登録されていません',
  model: 'モデルが見つかりません',
  effort: 'エフォートが非対応です',
  auth: 'プロバイダの認証が設定されていません',
};

/**
 * 使えない理由を 1 行にする。
 * @param reason 判定が返した理由
 * @returns 一覧に出す文
 */
export function describeReason(reason: UnavailableReason): string {
  const subject = subjectOf(reason);
  return subject === '' ? REASON_TEXT[reason.kind] : `${REASON_TEXT[reason.kind]}（${subject}）`;
}

/**
 * 理由に添える対象を返す。
 * @param reason 判定が返した理由
 * @returns 添える文。無ければ空
 */
function subjectOf(reason: UnavailableReason): string {
  if (reason.kind === 'provider') {
    return reason.provider;
  }
  if (reason.kind === 'model') {
    return `${reason.provider}/${reason.modelId}`;
  }
  if (reason.kind === 'effort') {
    return `対応: ${reason.supported.join('/')}`;
  }
  if (reason.kind === 'auth') {
    return reason.provider;
  }
  return '';
}

/**
 * 一覧の部品を作る。矢印で移動し、Esc で閉じる。
 * @param input 行、キー割り当て、装飾、閉じたときの呼び出し先
 * @returns `ctx.ui.custom()` に渡す部品
 */
export function presetList(input: PresetListInput): Component {
  const { rows, keybindings, style, done } = input;
  let selected = 0;

  /**
   * 選択を動かす。端は回り込む。
   * @param delta 動かす量
   */
  const move = (delta: number): void => {
    if (rows.length === 0) {
      return;
    }
    selected = (selected + delta + rows.length) % rows.length;
  };

  return {
    render: (width) => renderList({ rows, selected, style, width }),
    handleInput: (data) => {
      if (keybindings.matches(data, 'tui.select.up')) {
        move(-1);
      } else if (keybindings.matches(data, 'tui.select.down')) {
        move(1);
      } else if (keybindings.matches(data, 'tui.select.cancel')) {
        done();
      }
    },
    invalidate: () => {},
  };
}

/**
 * 行を読めた設定値にする。
 * @param target 読み取った指定
 * @param spec 設定に書かれた指定
 * @returns 一覧に出す設定値
 */
function contentOf(target: Target, spec: string): RowContent {
  return target.kind === 'target'
    ? { kind: 'preset', provider: target.provider, modelId: target.modelId, effort: target.effort }
    : { kind: 'unreadable', spec };
}

/**
 * 一覧を描く。
 * @param input 行、選択中の位置、装飾、幅
 * @returns 描く行
 */
function renderList(input: {
  readonly rows: readonly ListRow[];
  readonly selected: number;
  readonly style: Style;
  readonly width: number;
}): readonly string[] {
  const width = Math.max(24, input.width);
  const lines: string[] = [topBorder(width)];
  if (input.rows.length === 0) {
    lines.push(frame('  プリセットがありません', width));
  } else {
    const widths = columnWidths(input.rows);
    for (const [at, row] of input.rows.entries()) {
      const mark = at === input.selected ? '❯' : ' ';
      lines.push(frame(` ${mark} ${rowLine(row, widths)}`, width));
    }
  }
  const reasons = input.rows.flatMap((row) =>
    row.reason === undefined ? [] : [`⚠ ${row.name}：${row.reason}`],
  );
  if (reasons.length > 0) {
    lines.push(frame('', width));
    for (const reason of reasons) {
      lines.push(frame(` ${input.style.warning(reason)}`, width));
    }
  }
  lines.push(frame('', width));
  lines.push(frame(` ${input.style.dim('↑↓ 移動   Esc キャンセル')}`, width));
  lines.push(bottomBorder(width));
  return lines;
}

/**
 * 列ごとの最も広い幅を測る。
 * @param rows 並べる行
 * @returns 列ごとの幅
 */
function columnWidths(rows: readonly ListRow[]): ColumnWidths {
  /**
   * 1 列の最も広い幅。
   * @param pick 行から列の値を作る
   * @returns 見た目の幅
   */
  const widest = (pick: (row: ListRow) => string): number =>
    rows.reduce((width, row) => Math.max(width, visibleWidth(pick(row))), 0);
  return {
    name: widest((row) => row.name),
    provider: widest((row) => (row.content.kind === 'preset' ? row.content.provider : '')),
    modelId: widest((row) => (row.content.kind === 'preset' ? row.content.modelId : '')),
    effort: widest((row) => (row.content.kind === 'preset' ? row.content.effort : '')),
  };
}

/**
 * 1 行を列に分ける。読めない指定はモデルの列にそのまま置く。
 * @param row 並べる行
 * @param widths 列ごとの幅
 * @returns 列を揃えた 1 行
 */
function rowLine(row: ListRow, widths: ColumnWidths): string {
  const cells =
    row.content.kind === 'preset'
      ? [row.name, row.content.provider, row.content.modelId, row.content.effort]
      : [row.name, '', row.content.spec, ''];
  const columns = [widths.name, widths.provider, widths.modelId, widths.effort];
  return cells
    .map((cell, at) => padTo(cell, columns[at] ?? 0))
    .join('  ')
    .trimEnd();
}

/**
 * 見た目の幅まで空白で埋める。
 * @param text 埋める文字
 * @param width 目標の幅
 * @returns 埋めた文字
 */
function padTo(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - visibleWidth(text)));
}

/**
 * 枠の内側に 1 行を入れる。
 * @param text 中身
 * @param width 枠の幅
 * @returns 枠の 1 行
 */
function frame(text: string, width: number): string {
  const inner = Math.max(0, width - 2);
  const clipped = truncateToWidth(text, inner, '');
  return `│${clipped}${' '.repeat(Math.max(0, inner - visibleWidth(clipped)))}│`;
}

/**
 * 枠の上を作る。
 * @param width 枠の幅
 * @returns 枠の 1 行
 */
function topBorder(width: number): string {
  return edge('╭', '╮', 'Model Presets', width);
}

/**
 * 枠の下を作る。
 * @param width 枠の幅
 * @returns 枠の 1 行
 */
function bottomBorder(width: number): string {
  return edge('╰', '╯', '', width);
}

/**
 * 枠の上下を 1 行にする。
 * @param left 左端
 * @param right 右端
 * @param title 線の中に置く題名
 * @param width 枠の幅
 * @returns 枠の 1 行
 */
function edge(left: string, right: string, title: string, width: number): string {
  const inner = Math.max(0, width - 2);
  const head = title === '' ? '' : ` ${title} `;
  return `${left}${truncateToWidth(head + '─'.repeat(inner), inner, '')}${right}`;
}

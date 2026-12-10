/**
 * `assistant` の表示。
 *
 * 1 回の呼び出しで 1 つの表示欄を使い、子ごとに 1 行を更新する。実行中の行はスピナーと
 * 直近の作業（`read src/auth.ts`）を、終わった行は英語の状態ラベルを出す。
 * 状態や作業の中身を翻訳したり、解釈して説明文を作ったりはしない。
 */

import type {
  AgentToolResult,
  Theme,
  ToolRenderResultOptions,
} from '@earendil-works/pi-coding-agent';
import { getMarkdownTheme } from '@earendil-works/pi-coding-agent';
import { Container, Markdown, Text } from '@earendil-works/pi-tui';
import type { Component } from '@earendil-works/pi-tui';
import type { Static } from 'typebox';
import { stateLabel, type AssistantDetails, type TaskRow } from '../tool/assistant.ts';
import type { PARAMETERS } from '../tool/request.ts';

/** 行が持つ描画の状態。ツール欄の行ごとに 1 つ持たれる */
export interface AssistantRenderState {
  frame?: number;
  timer?: ReturnType<typeof setInterval>;
}

/** 描画に使う文脈のうち、ここが見るもの */
export interface RenderContext {
  readonly state: AssistantRenderState;
  readonly isPartial: boolean;
  readonly invalidate: () => void;
}

/** スピナーのこま。公式の `Loader` と同じ並び */
const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const;

/** 実行中だけタイマーを回して、行を描き直す */
function advance(context: RenderContext, running: boolean): number {
  const state = context.state;
  if (!running) {
    if (state.timer !== undefined) {
      clearInterval(state.timer);
      state.timer = undefined;
    }
    return 0;
  }
  if (state.timer === undefined) {
    state.timer = setInterval(() => {
      state.frame = (state.frame ?? 0) + 1;
      context.invalidate();
    }, 120);
    state.timer.unref();
  }
  return state.frame ?? 0;
}

/** 行の先頭の記号 */
function iconOf(row: TaskRow, frame: number, theme: Theme): string {
  if (row.state === 'done') {
    return theme.fg('success', '✓');
  }
  if (row.state === 'failed') {
    return theme.fg('error', '✗');
  }
  if (row.state === 'aborted') {
    return theme.fg('warning', '⊘');
  }
  return theme.fg('accent', FRAMES[frame % FRAMES.length] ?? '⠋');
}

/** 実行中の状態か */
function isRunning(row: TaskRow): boolean {
  return row.state === 'pending' || row.state === 'preparing' || row.state === 'running';
}

/** 1 行分の見出し。実行中は作業を、終わったらラベルを出す */
function headOf(row: TaskRow, frame: number, theme: Theme): string {
  const name = theme.fg('accent', row.name);
  const label = stateLabel(row.state);
  const detail = isRunning(row) ? (row.activity === '' ? label : row.activity) : label;
  return `${iconOf(row, frame, theme)} ${name}  ${theme.fg('muted', detail)}`;
}

/** 呼び出しの行。どのロールに渡したか（名前）だけを出す */
export function renderCall(args: Static<typeof PARAMETERS>, theme: Theme): Component {
  const roles = args.tasks.map((task) => ('role' in task ? task.role : task.continue));
  const summary = roles.length === 0 ? `${args.tasks.length} task(s)` : roles.join(', ');
  return new Text(
    `${theme.fg('toolTitle', theme.bold('assistant '))}${theme.fg('muted', summary)}`,
    0,
    0,
  );
}

/** 結果の行。子ごとの 1 行を、終わった順ではなく入力順に並べる */
export function renderResult(
  result: AgentToolResult<AssistantDetails>,
  options: ToolRenderResultOptions,
  theme: Theme,
  context: RenderContext,
): Component {
  const rows = result.details.tasks;
  const frame = advance(context, context.isPartial);
  const done = rows.filter((row) => !isRunning(row)).length;
  const markdownTheme = getMarkdownTheme();
  const container = new Container();
  container.addChild(new Text(theme.fg('muted', `${done}/${rows.length} done`), 0, 0));
  for (const row of rows) {
    container.addChild(new Text(headOf(row, frame, theme), 0, 0));
    if (options.expanded && !isRunning(row)) {
      // 展開したときは、子に渡した指示と、結果をそのまま見せる
      container.addChild(new Text(theme.fg('dim', row.task), 1, 0));
      if (row.text !== '') {
        container.addChild(new Markdown(row.text, 1, 0, markdownTheme));
      }
    }
  }
  return container;
}

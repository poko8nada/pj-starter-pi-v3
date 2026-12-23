/**
 * @typedef {{ readonly run: boolean, readonly only: string | undefined }} Args
 * @typedef {import('./targets.mjs').Label} Label
 */

/**
 * 引数を解釈する（副作用なし）。
 *
 * @param {readonly string[]} argv `process.argv.slice(2)` の形
 * @returns {Args}
 */
export function parseArgs(argv) {
  let run = false;
  /** @type {string | undefined} */
  let only;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--run') {
      run = true;
    } else if (arg === '--only') {
      const value = argv[i + 1];
      if (value === undefined) {
        throw new Error('missing a value for --only');
      }
      only = value;
      i += 1;
    } else if (typeof arg === 'string' && arg.startsWith('--only=')) {
      const value = arg.slice('--only='.length);
      if (value === '') {
        throw new Error('missing a value for --only');
      }
      only = value;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return { run, only };
}

/**
 * 表示の行を作る（副作用なし）。label ごとに、無ければ `no <label> to <verb>`、パスを持たない物は見出しと説明だけ、パスを持つ物は件数と中身を出す。見出しがあれば末尾に足す。
 *
 * @param {readonly Label[]} labels 出す label（一覧の順）
 * @param {readonly { readonly action?: string, readonly label: string, readonly at?: string, readonly path?: string }[]} plan 見つけた物
 * @param {readonly string[]} [headings] 並べた見出し（空なら行を足さない）
 * @returns {readonly string[]} 表示の行
 */
export function planLines(labels, plan, headings = []) {
  const lines = [];
  for (const item of labels) {
    const targets = plan.filter((entry) => entry.label === item.label);
    const listed = targets.filter((target) => target.at !== undefined);
    if (targets.length === 0) {
      lines.push(`no ${item.label} to ${item.verb}`);
    } else if (listed.length === 0) {
      const detail = item.detail === undefined ? '' : ` ${item.detail}`;
      lines.push(`${item.label}:${detail}`);
    } else {
      const detail = item.detail === undefined ? '' : ` ${item.detail}`;
      lines.push(`${item.label} (${listed.length}):${detail}`);
      for (const target of listed) {
        lines.push(`  ${target.at}`);
      }
    }
  }
  if (headings.length > 0) {
    lines.push(`headings: README headings to fill: ${headings.join(', ')}`);
  }
  return lines;
}

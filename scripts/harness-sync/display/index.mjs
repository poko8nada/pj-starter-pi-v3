// 表示の行を作る（副作用なし）。
/**
 * どちらへ運ぶか
 * @typedef {'pull' | 'push'} Direction
 */

/**
 * 表示の行を作る（副作用なし）。
 * @param {Direction} direction 向き
 * @param {{ readonly starter: string, readonly root: string, readonly diff: import('../diff/index.mjs').Diff, readonly install: string | null, readonly run: boolean }} plan 表示の材料
 * @returns {readonly string[]}
 */
export function formatLines(direction, plan) {
  /** @type {string[]} */
  const lines = [];
  lines.push(
    direction === 'pull'
      ? `pull: ${plan.starter} → ${plan.root}`
      : `push: ${plan.root} → ${plan.starter}`,
  );
  if (plan.install !== null) {
    lines.push(`install: ${plan.install} — run \`pnpm install\` at the root after copying.`);
  }
  if (plan.diff.missing.length === 0) {
    lines.push('missing: none');
  } else {
    lines.push(
      `missing (${plan.diff.missing.length}): these patterns matched nothing in the source.`,
    );
    for (const rel of plan.diff.missing) {
      lines.push(`  ${rel}`);
    }
  }
  if (plan.diff.copy.length === 0) {
    lines.push('copy: none');
  } else {
    lines.push(
      `copy (${plan.diff.copy.length}): these files are new or different and will be copied.`,
    );
    for (const rel of plan.diff.copy) {
      lines.push(`  ${rel}`);
    }
  }
  if (!plan.run) {
    lines.push('dry run. Add --run to copy.');
  }
  return lines;
}

const FENCE = /^(`{3,}|~{3,})/;

/**
 * 見出しの後ろにある最初のフェンス付きブロックの中身を返す（副作用なし）。無ければ null。
 *
 * @param {string} text 読んだファイル
 * @param {string} heading 見出しの行
 * @returns {string | null}
 */
export function blockUnder(text, heading) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) {
    return null;
  }
  let mark = '';
  let open = -1;
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (open === -1) {
      const found = FENCE.exec(line);
      if (found) {
        mark = found[1];
        open = i;
      }
      continue;
    }
    if (line === mark) {
      return lines.slice(open + 1, i).join('\n');
    }
  }
  return null;
}

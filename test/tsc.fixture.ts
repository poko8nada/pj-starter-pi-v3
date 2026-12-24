/**
 * `tsc` のスタブを作る fixture（feature が所有しないホストの形）。
 *
 * テストの外から呼ばれても、`node_modules/.bin/tsc` を書くだけで、待ち続けずに返る。
 * 拒否の例外は投げない。テストの外から呼ばれた場合も、与えられた root の下に書くだけである。
 */
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { writeFile } from '../tooling/test-support/file-tree.fixture.ts';

export function stubTsc(root: string): void {
  const stub = writeFile(
    root,
    join('node_modules', '.bin', 'tsc'),
    '#!/usr/bin/env node\n' +
      "const at = process.argv.indexOf('-p');\n" +
      'const got = at >= 0 ? (process.argv[at + 1] ?? "") : "";\n' +
      'console.log(`stub -p ${got}`);\n' +
      'const fail = process.env.STUB_FAIL ?? "";\n' +
      'if (fail !== "" && got.includes(fail)) process.exit(1);\n' +
      'process.exit(0);\n',
  );
  chmodSync(stub, 0o755);
}

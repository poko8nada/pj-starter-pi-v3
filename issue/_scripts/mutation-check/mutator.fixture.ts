import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { writeFile } from '../../../test/scripts.fixture.ts';

/** テスト外では作成を拒否する。別のディレクトリで起動した場合は拒否する。 */
export function stubMutator(root: string, exitCode: number, stdout: string): void {
  if (!process.env.VITEST || root === process.cwd()) {
    throw new Error('mutator stub requires a separate test root');
  }
  const bin = writeFile(
    root,
    'node_modules/.bin/mutator',
    `#!/usr/bin/env node
const root = ${JSON.stringify(root)};
const fs = require('node:fs');
if (fs.realpathSync(process.cwd()) !== fs.realpathSync(root)) throw new Error('wrong working directory');
fs.writeFileSync(${JSON.stringify(join(root, 'args.json'))}, JSON.stringify(process.argv.slice(2)));
fs.writeFileSync(${JSON.stringify(join(root, 'env.json'))}, JSON.stringify(process.env));
process.stderr.write('progress\\n');
process.stdout.write(${JSON.stringify(stdout)});
process.exitCode = ${exitCode};
`,
  );
  chmodSync(bin, 0o755);
}

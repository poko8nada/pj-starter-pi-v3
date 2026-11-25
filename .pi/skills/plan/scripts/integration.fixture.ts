/** plan の Integration テストで共有する、サイクルの一時ツリー。 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from '../../../../test/temp-dir.ts';

export const setupCycle = () => {
  const root = tempDir();
  const cycleDir = join(root, 'cycles', '261111-064-dev');
  mkdirSync(join(cycleDir, 'affected'), { recursive: true });
  writeFileSync(join(cycleDir, 'adr.md'), '# ADR 064\n\n## 01: 一\n\n## 02: 二\n');
  writeFileSync(
    join(cycleDir, 'affected', '01.md'),
    `## 01: 一

### Code

- Path: \`src/a.ts\`
  - Kind: \`module\`
- Path: \`src/b/\`
  - Kind: \`dir\`
- Path: \`src/b/c.ts\`
  - Kind: \`module\`
`,
  );
  writeFileSync(
    join(cycleDir, 'affected', '02.md'),
    `## 02: 二

### Code

- Path: \`README.md\`
  - Kind: \`doc\`
`,
  );
  return { root, cycleDir };
};

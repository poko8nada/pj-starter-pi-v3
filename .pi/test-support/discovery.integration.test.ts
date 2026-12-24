/**
 * Pi の拡張自動検出が、`.pi/extensions` の拡張だけを読み込み、`.pi/test-support` の共有 fixture を読み込まないことを確かめる。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverAndLoadExtensions } from '@earendil-works/pi-coding-agent';
import { tempDir } from '../../tooling/test-support/temp-dir.fixture.ts';

describe('discoverAndLoadExtensions', () => {
  it('(happy) 一時プロジェクトに自動検出対象の拡張と、読み込まれれば区別できる共有Fixtureがある → Piが拡張として読み込むのは自動検出対象の拡張だけである', async () => {
    const root = tempDir('pi-discovery-');
    const agentDir = join(root, 'agent');
    mkdirSync(join(root, '.pi', 'extensions', 'demo'), { recursive: true });
    mkdirSync(join(root, '.pi', 'test-support'), { recursive: true });
    writeFileSync(
      join(root, '.pi', 'extensions', 'demo', 'index.ts'),
      'export default function (): void {}\n',
    );
    writeFileSync(
      join(root, '.pi', 'test-support', 'settings.fixture.ts'),
      "export default function (): void {\n  throw new Error('shared fixture must not load');\n}\n",
    );

    const result = await discoverAndLoadExtensions([], root, agentDir);

    expect(result.errors).toEqual([]);
    expect(result.extensions.map((extension) => relative(root, extension.path))).toEqual([
      '.pi/extensions/demo/index.ts',
    ]);
  });
});

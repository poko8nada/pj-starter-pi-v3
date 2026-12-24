/**
 * `tooling/checks/tool-exec/index.ts` の同期実行を試す。
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot } from '../../test-support/file-tree.fixture.ts';
import { spawnExec } from './index.ts';

describe('spawnExec', () => {
  it('(happy) 標準出力を返すコマンド → 終了コード0と出力を返す', async () => {
    const result = await spawnExec(process.execPath, ['-e', 'process.stdout.write("ok")']);

    expect(result).toEqual({ code: 0, stdout: 'ok', stderr: '', killed: false, truncated: false });
  });

  it('(error) コマンドを起動できない → 失敗コードとエラーメッセージを返す', async () => {
    const root = fakeRoot();
    const result = await spawnExec(join(root, 'missing-bin'), []);

    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('ENOENT');
    expect(result.killed).toBe(false);
  });
});

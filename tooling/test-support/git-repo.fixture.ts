/**
 * 実 Git を使う結合テストのためのリポジトリ準備である。
 *
 * 何をする物か
 * - `gitRepo()` は一時ディレクトリにリポジトリを作り、作成者を設定して、指定があれば初期コミットを作る。
 * - 操作は公開入口の `createGit` の操作だけで行い、Git の引数や出力形式をテストへ持ち込まない。
 *
 * どう呼ぶか
 * - テストの中か `beforeEach` で呼ぶ。後始末は `tooling/test-support/temp-dir.fixture.ts` の `afterEach` が行う。
 *
 * テストの外での挙動
 * - 読み込みに使う `temp-dir.fixture.ts` が vitest の外では使えないため、読み込み時に拒否する。
 */
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tempDir } from './temp-dir.fixture.ts';
import { createGit } from '../git/index.ts';
import type { Git, Identity } from '../git/index.ts';

/** テスト用のリポジトリの作成条件である。 */
export interface GitRepoOptions {
  readonly files?: Readonly<Record<string, string>>;
  /** 指定したメッセージで初期コミットを作る。省略するとコミットしない。 */
  readonly commit?: string;
  readonly identity?: Identity;
}

/** 準備した一時リポジトリと、その操作に使う Git の公開入口である。 */
export interface GitRepo {
  readonly dir: string;
  readonly git: Git;
}

const DEFAULT_IDENTITY: Identity = { name: 'test', email: 'test@example.com' };

/** 一時リポジトリを作り、ファイルと初期コミットを準備する。 */
export function gitRepo(options: GitRepoOptions = {}): GitRepo {
  const dir = realpathSync(tempDir());
  const git = createGit(process.env);
  git.initRepo(dir);
  git.configureIdentity(dir, options.identity ?? DEFAULT_IDENTITY);
  for (const [path, content] of Object.entries(options.files ?? {})) {
    const absolute = join(dir, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content);
  }
  if (options.commit !== undefined) {
    git.stageAll(dir);
    git.commit(dir, options.commit);
  }
  return { dir, git };
}

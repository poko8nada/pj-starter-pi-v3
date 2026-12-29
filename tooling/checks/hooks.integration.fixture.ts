import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createGit } from '../git/index.ts';
import { gitRepo, type GitRepo } from '../test-support/git-repo.fixture.ts';
import { linkNodeBin, linkNodeModule } from '../test-support/file-tree.fixture.ts';
import { writeToolStub } from './test-support/cli.fixture.ts';

export interface HookRepo extends GitRepo {
  readonly log: () => readonly string[];
  readonly clearLog: () => void;
  readonly commit: (message: string) => void;
  readonly write: (path: string, content: string) => void;
  readonly fileAtHead: (path: string) => string;
  readonly holePath: (path: string) => string;
}

function write(root: string, path: string, content: string): string {
  const absolute = join(root, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
  return absolute;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function packageScript(name: string, command: string): string {
  return `node tooling/hook-log.mjs ${name} && ${command}`;
}

function copyTooling(root: string): void {
  const base = process.cwd();
  for (const dir of ['checks', 'git', 'vitest', 'config']) {
    cpSync(join(base, 'tooling', dir), join(root, 'tooling', dir), {
      recursive: true,
      filter: (source) => !/\.(test|fixture)\.ts$/u.test(source),
    });
  }
  copyFileSync(
    join(base, 'tooling', 'checks', 'ja-check', 'index.ts'),
    join(root, 'tooling', 'checks', 'ja-check', 'cli.ts'),
  );
  write(
    root,
    join('tooling', 'checks', 'ja-check', 'index.ts'),
    `import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

appendFileSync('.hook-log', 'ja-check\\n');
const result = spawnSync(process.execPath, ['tooling/checks/ja-check/cli.ts', ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(result.status ?? 1);
`,
  );
  write(
    root,
    'tooling/hook-log.mjs',
    `import { appendFileSync } from 'node:fs';
appendFileSync('.hook-log', \`\${process.argv[2]}\\n\`);
`,
  );
}

function writeConfig(root: string, base: string): void {
  const parsed: unknown = JSON.parse(readFileSync(join(base, '.oxfmtrc.json'), 'utf8'));
  if (!isRecord(parsed)) {
    throw new Error('.oxfmtrc.json must be an object');
  }
  const existing = Array.isArray(parsed.ignorePatterns) ? parsed.ignorePatterns.map(String) : [];
  const format = { ...parsed, ignorePatterns: [...existing, 'ignored.yaml'] };
  write(root, '.oxfmtrc.json', `${JSON.stringify(format, null, 2)}\n`);
  copyFileSync(join(base, '.oxlintrc.json'), join(root, '.oxlintrc.json'));
  copyFileSync(join(base, 'lefthook.yaml'), join(root, 'lefthook.yaml'));
  write(root, '.gitignore', 'node_modules\n.hook-log\n');
  write(root, '.npmrc', 'verify-deps-before-run=false\n');
  write(root, 'tsconfig.json', '{}\n');
}

function writePackageJson(root: string): void {
  write(
    root,
    'package.json',
    `${JSON.stringify(
      {
        name: 'hooks-test',
        private: true,
        scripts: {
          format: packageScript('format', 'node tooling/checks/format/index.ts'),
          lint: packageScript('lint', 'node tooling/checks/lint/index.ts'),
          typecheck: packageScript('typecheck', 'node tooling/checks/typecheck/index.ts'),
          'typecheck:staged': packageScript(
            'typecheck',
            'node tooling/checks/typecheck/index.ts --files',
          ),
          'suppression-check': packageScript(
            'suppression-check',
            'node tooling/checks/suppression-check/index.ts',
          ),
          'git-check': packageScript('git-check', 'node tooling/checks/git-check/index.ts'),
          'test:related': packageScript('test', 'node tooling/vitest/index.ts related --run'),
          'test:run': packageScript('test', 'node tooling/vitest/index.ts run'),
        },
      },
      null,
      2,
    )}\n`,
  );
}

function writeStubs(root: string): void {
  const base = process.cwd();
  const failCheck = `const fail = (process.env.HOOK_FAIL ?? '').split(',');`;
  const realOxfmt = JSON.stringify(join(base, 'node_modules', '.bin', 'oxfmt'));
  const realOxlint = JSON.stringify(join(base, 'node_modules', '.bin', 'oxlint'));
  writeToolStub(
    root,
    'oxfmt',
    `${failCheck}
if (fail.includes('format')) process.exit(1);
const result = require('node:child_process').spawnSync(${realOxfmt}, process.argv.slice(2), { stdio: 'inherit' });
process.exit(result.status ?? 1);`,
  );
  writeToolStub(
    root,
    'oxlint',
    `${failCheck}
if (fail.includes('lint')) process.exit(1);
const result = require('node:child_process').spawnSync(${realOxlint}, process.argv.slice(2), { stdio: 'inherit' });
process.exit(result.status ?? 1);`,
  );
  writeToolStub(
    root,
    'tsc',
    `${failCheck}
process.exit(fail.includes('typecheck') ? 1 : 0);`,
  );
  writeToolStub(
    root,
    'vitest',
    `${failCheck}
process.exit(fail.includes('test') ? 1 : 0);`,
  );
  linkNodeBin(root, 'lefthook');
  linkNodeBin(root, 'tsgolint');
  linkNodeModule(root, 'typescript');
  linkNodeModule(root, 'oxlint-tsgolint');
}

function hookEnv(dir: string): NodeJS.ProcessEnv {
  const path = `${join(dir, 'node_modules', '.bin')}:${process.env.PATH ?? ''}`;
  return { ...process.env, PATH: path };
}

function installHooks(root: string): void {
  const result = spawnSync(
    join(process.cwd(), 'node_modules', '.bin', 'lefthook'),
    ['install', '--force'],
    { cwd: root, encoding: 'utf8', env: hookEnv(root) },
  );
  if (result.status !== 0) {
    throw new Error(`lefthook install failed: ${result.stderr}`);
  }
}

export function hookRepo(files: Readonly<Record<string, string>> = {}): HookRepo {
  const repo = gitRepo();
  writeConfig(repo.dir, process.cwd());
  writePackageJson(repo.dir);
  copyTooling(repo.dir);
  writeStubs(repo.dir);
  for (const [path, content] of Object.entries(files)) {
    write(repo.dir, path, content);
  }
  repo.git.stageAll(repo.dir);
  repo.git.commit(repo.dir, 'base');
  installHooks(repo.dir);
  return {
    ...repo,
    log: () => {
      try {
        return readFileSync(join(repo.dir, '.hook-log'), 'utf8').trim().split('\n');
      } catch {
        return [];
      }
    },
    clearLog: () => {
      rmSync(join(repo.dir, '.hook-log'), { force: true });
    },
    commit: (message) => {
      const git = createGit(hookEnv(repo.dir));
      git.commit(repo.dir, message);
    },
    write: (path, content) => {
      write(repo.dir, path, content);
    },
    fileAtHead: (path) => repo.git.fileAtHead(repo.dir, path),
    holePath: (path) => join(repo.dir, path),
  };
}

export function runPrePushHook(repo: GitRepo): {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
} {
  const hook = join(repo.git.gitDir(repo.dir), 'hooks', 'pre-push');
  const result = spawnSync(hook, [], {
    cwd: repo.dir,
    encoding: 'utf8',
    env: hookEnv(repo.dir),
  });
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

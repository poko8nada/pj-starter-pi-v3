import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../test/temp-dir.ts';
import { adrSkeleton } from './scripts/adr.mjs';
import { cycleTree } from './scripts/cycle.fixture.ts';
import {
  appendEntry,
  createLeafDir,
  cycleDirName,
  dirNames,
  openCycleDir,
} from './scripts/cycle.mjs';

describe('createLeafDir', () => {
  it('(happy) 空の tmp → 葉 dir を作る', () => {
    const root = tempDir();
    const parent = join(root, 'cycles');
    mkdirSync(parent);
    const leaf = createLeafDir(parent, cycleDirName(16, '261010', 'main'));
    expect(existsSync(leaf)).toBe(true);
  });

  it('(error) 既存の dir → 投げる', () => {
    const root = tempDir();
    const parent = join(root, 'cycles');
    mkdirSync(parent);
    createLeafDir(parent, cycleDirName(16, '261010', 'main'));
    expect(() => createLeafDir(parent, cycleDirName(16, '261010', 'main'))).toThrow();
  });
});

describe('dirNames', () => {
  it('(happy) 両ルート → 名前を集める', () => {
    const root = tempDir();
    const cyclesDir = join(root, 'cycles');
    const archiveDir = join(cyclesDir, 'archive');
    const cycleName = cycleDirName(15, '261010', 'main');
    const oldName = '014-2026-10-09';
    mkdirSync(archiveDir, { recursive: true });
    mkdirSync(join(cyclesDir, cycleName));
    mkdirSync(join(archiveDir, oldName));
    const expected = [oldName, cycleName, 'archive'].toSorted();
    expect(dirNames(cyclesDir, archiveDir).toSorted()).toEqual(expected);
  });

  it('(empty) 無いルート → 空', () => {
    const root = tempDir();
    expect(dirNames(join(root, 'cycles'), join(root, 'archive'))).toEqual([]);
  });
});

describe('openCycleDir', () => {
  it('(happy) adr.md を持ち close.md を持たないサイクルが1つ → その dir を返す', () => {
    const { cyclesDir, dirs } = cycleTree();
    expect(openCycleDir(cyclesDir)).toBe(dirs[0]);
  });

  it('(empty) adr.md を持つサイクルがない → null を返す', () => {
    const root = tempDir();
    expect(openCycleDir(join(root, 'cycles'))).toBe(null);
  });

  it('(empty) dir はあるが adr.md がない → null を返す', () => {
    const { cyclesDir } = cycleTree([{ adr: null }]);
    expect(openCycleDir(cyclesDir)).toBe(null);
  });

  it('(empty) adr.md と close.md を持つ → null', () => {
    const { cyclesDir } = cycleTree([{ close: '# Close\n' }]);
    expect(openCycleDir(cyclesDir)).toBe(null);
  });

  it('(happy) 開いたサイクルが2つ → NNN の大きい方を返す', () => {
    const { cyclesDir, dirs } = cycleTree([{}, { name: cycleDirName(16, '261011', 'main') }]);
    expect(openCycleDir(cyclesDir)).toBe(dirs[1]);
  });
});

const entry = (
  decision: string,
  context = '- C1: 前提\n- C2: 制約',
  research = '- F1: 事実',
  bodies: { details?: string; scope?: string } = {},
) => {
  const { details = '- 例\n  ```text\n  何か\n  ```', scope = '- In:\n  - format: 何か' } = bodies;
  return `# ADR 001

## 01: <トピック>

Type: _Full_

### Context

${context}

### Research & Trial

${research}

### Scope

${scope}

### Decision

${decision}

#### Details

${details}

### Definition

- \`Unit.<name>\`(updated): 新しい行
`;
};

const decision = (lines: string) => `- Status:
- Main: この関心事は、何がどうなるか
${lines}
`;

const carried =
  '  - Add:\n      - 何か（C1, F1）\n- Policy:\n  - Allowed:\n    - 何か（C2）\n  - Forbidden:\n    - なし';

describe('CLI', () => {
  const script = fileURLToPath(new URL('./scripts/index.mjs', import.meta.url));

  it('(happy) --add → adr.md に追記し affected を作る', () => {
    const { root, dirs } = cycleTree([
      { adr: adrSkeleton(15, '一'), affected: [{ nn: 1, title: '一' }] },
    ]);
    const done = spawnSync(process.execPath, [script, '--root', root, '--add', '二'], {
      encoding: 'utf8',
    });
    expect(done.status).toBe(0);
    const adrAfter = readFileSync(join(dirs[0], 'adr.md'), 'utf8');
    const affectedAfter = readFileSync(join(dirs[0], 'affected', '02.md'), 'utf8');
    expect(adrAfter).toContain('## 02: 二');
    expect(affectedAfter).toContain('## 02: 二');
    expect(adrAfter.match(/^# ADR /gm) ?? []).toHaveLength(1);
  });

  it('(happy) --add でサイクルなし → 題名付きで新規作成', () => {
    const { root } = cycleTree([]);
    const done = spawnSync(process.execPath, [script, '--root', root, '--add', '一'], {
      encoding: 'utf8',
    });
    expect(done.status).toBe(0);
    const names = readdirSync(join(root, 'cycles'));
    expect(names).toHaveLength(1);
    const leaf = join(join(root, 'cycles'), names[0]);
    expect(readFileSync(join(leaf, 'adr.md'), 'utf8')).toContain('## 01: 一');
    expect(readFileSync(join(leaf, 'affected', '01.md'), 'utf8')).toContain('## 01: 一');
  });

  it('(happy) --add Simple でサイクルなし → Simple で新規作成', () => {
    const { root } = cycleTree([]);
    const done = spawnSync(process.execPath, [script, '--root', root, '--add', '一', 'Simple'], {
      encoding: 'utf8',
    });
    expect(done.status).toBe(0);
    const names = readdirSync(join(root, 'cycles'));
    expect(names).toHaveLength(1);
    const leaf = join(join(root, 'cycles'), names[0]);
    const adr = readFileSync(join(leaf, 'adr.md'), 'utf8');
    expect(adr).toContain('## 01: 一');
    expect(adr).toContain('Type: _Simple_');
    expect(adr).toContain('### Scope\n\n_omission_');
    expect(adr).toContain('#### Details\n\n_omission or if needed_');
    expect(readFileSync(join(leaf, 'affected', '01.md'), 'utf8')).toContain('## 01: 一');
  });

  it('(happy) --delete → adr と affected から削除して振り直す', () => {
    const { root, dirs } = cycleTree([
      {
        adr: appendEntry(appendEntry(adrSkeleton(15, '一'), 2, '二'), 3, '三'),
        affected: [
          { nn: 1, title: '一' },
          { nn: 2, title: '二' },
          { nn: 3, title: '三' },
        ],
      },
    ]);
    const affectedDir = join(dirs[0], 'affected');
    const done = spawnSync(process.execPath, [script, '--root', root, '--delete', '2'], {
      encoding: 'utf8',
    });
    expect(done.status).toBe(0);
    const adrAfter = readFileSync(join(dirs[0], 'adr.md'), 'utf8');
    expect(adrAfter).not.toContain('二');
    expect(readFileSync(join(affectedDir, '01.md'), 'utf8')).toContain('## 01: 一');
    expect(readFileSync(join(affectedDir, '02.md'), 'utf8')).toContain('## 02: 三');
    expect(existsSync(join(affectedDir, '03.md'))).toBe(false);
  });

  it('(happy) --set 題名 → 両ファイルの題名を置き換え、Type を保つ', () => {
    const { root, dirs } = cycleTree([
      { adr: adrSkeleton(15, '旧', 'Simple'), affected: [{ nn: 1, title: '旧' }] },
    ]);
    const done = spawnSync(process.execPath, [script, '--root', root, '--set', '1', '新'], {
      encoding: 'utf8',
    });
    expect(done.status).toBe(0);
    const adrAfter = readFileSync(join(dirs[0], 'adr.md'), 'utf8');
    expect(adrAfter).toContain('## 01: 新');
    expect(adrAfter).toContain('Type: _Simple_');
    expect(readFileSync(join(dirs[0], 'affected', '01.md'), 'utf8')).toContain('## 01: 新');
  });

  it('(happy) --set Type あり → Type 行と本文を変える', () => {
    const { root, dirs } = cycleTree([
      { adr: adrSkeleton(15, '旧'), affected: [{ nn: 1, title: '旧' }] },
    ]);
    const done = spawnSync(
      process.execPath,
      [script, '--root', root, '--set', '1', '新', 'Simple'],
      {
        encoding: 'utf8',
      },
    );
    expect(done.status).toBe(0);
    const adrAfter = readFileSync(join(dirs[0], 'adr.md'), 'utf8');
    expect(adrAfter).toContain('## 01: 新');
    expect(adrAfter).toContain('Type: _Simple_');
    expect(readFileSync(join(dirs[0], 'affected', '01.md'), 'utf8')).toContain('## 01: 新');
  });

  it('(happy) --check 不足なし → 通る', () => {
    const { root } = cycleTree([{ adr: entry(decision(carried)), affected: [] }]);
    const done = spawnSync(process.execPath, [script, '--root', root, '--check'], {
      encoding: 'utf8',
    });
    expect(done.status).toBe(0);
  });

  it('(error) 操作なし → 理由付きで止まる', () => {
    const root = tempDir();
    const done = spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
    expect(done.status).not.toBe(0);
    expect(`${done.stderr}${done.stdout}`).toMatch(/no operation/);
  });
});

import { describe, expect, it } from 'vitest';
import { classifyFile } from './index.ts';

describe('classifyFile', () => {
  it('(happy) app/main.ts がincludeに一致し、除外に該当しない → 変異と変更時の再評価の両方に使う', () => {
    expect(classifyFile('app/main.ts', 'starter')).toBe('mutation');
  });

  it('(happy) 検査範囲内にtest・spec・fixtureの各ファイルがある → 変異させず変更時の再評価だけに使う', () => {
    for (const file of ['src/a.test.ts', 'src/b.spec.ts', 'src/c.fixture.ts', 'test/helper.ts']) {
      expect(classifyFile(file, 'starter')).toBe('reevaluation');
    }
  });

  it('(happy) ルートと.pi配下のdist・node_modulesにテストやFixtureがある → 除外領域のファイルは再評価にも含まれない', () => {
    for (const file of [
      'dist/a.test.ts',
      '.pi/dist/a.test.ts',
      'node_modules/pkg/a.fixture.ts',
      '.pi/node_modules/pkg/b.test.ts',
    ]) {
      expect(classifyFile(file, 'starter')).toBe('outside');
    }
  });

  it('(happy) 領域除外に該当しない通常の型宣言や設定ファイルがあり、テスト・Fixtureには該当しない → 変更時の対象を判定する → 変異にも再評価にも使わない対象外の分類になる', () => {
    expect(classifyFile('types/a.d.ts', 'starter')).toBe('outside');
    expect(classifyFile('vite.config.ts', 'starter')).toBe('outside');
  });

  it('(happy) product で開発基盤の実装を判定する → 再評価にも含めず対象外にする', () => {
    expect(classifyFile('tooling/git/index.ts', 'product')).toBe('outside');
    expect(classifyFile('tooling/git/index.ts', 'starter')).toBe('mutation');
  });
});

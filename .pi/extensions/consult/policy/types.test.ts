import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../../test/temp-dir.ts';
import { aTypePolicy, aTypesText } from '../consult.fixture.ts';
import { CONFIG_FILE, loadTypes, parseTypes, resolveType } from './types.ts';

// 設定の読み込みは毎回ファイルを触る。保存場所は `test/temp-dir.ts` の helper（後始末も helper がする）。
function writeConfig(text: string): string {
  const dir = tempDir();
  writeFileSync(join(dir, CONFIG_FILE), text);
  return dir;
}

describe('parseTypes', () => {
  it('(happy) 正しい本文 → その名前の type', () => {
    const first = aTypePolicy({ name: 'alpha' });
    const second = aTypePolicy({ name: 'beta' });
    const names = parseTypes(aTypesText(first, second)).map((type) => type.name);
    expect(names.toSorted()).toEqual([first.name, second.name].toSorted());
  });

  it('(error) JSON が壊れている → エラー', () => {
    expect(() => parseTypes('{')).toThrow(/not valid JSON/);
  });

  it('(happy) 列挙にある編集の道具 → そのまま通る', () => {
    const tools = ['read', 'quick_edit', 'target_edit'];
    const [type] = parseTypes(aTypesText(aTypePolicy({ tools })));
    expect(type?.tools).toEqual(tools);
  });

  it('(error) 列挙にないツール名 → エラー', () => {
    const unknownTool = 'reed';
    expect(() => parseTypes(aTypesText(aTypePolicy({ tools: ['read', unknownTool] })))).toThrow(
      unknownTool,
    );
  });

  it('(error) types が配列でない → エラー', () => {
    expect(() => parseTypes('{"types": {}}')).toThrow(/must be an array/);
  });

  it('(error) types が空 → エラー', () => {
    expect(() => parseTypes('{"types": []}')).toThrow(/must not be empty/);
  });

  it('(error) 名前が重複 → エラー', () => {
    const twice = aTypePolicy({ name: 'alpha' });
    expect(() => parseTypes(aTypesText(twice, twice))).toThrow(/duplicated/);
  });
});

describe('loadTypes', () => {
  it('(happy) 設定を書き換える → 次の読み込みに効く', () => {
    const first = aTypePolicy({ name: 'first' });
    const second = aTypePolicy({ name: 'second' });
    const dir = writeConfig(aTypesText(first));
    expect(loadTypes(dir).map((type) => type.name)).toEqual([first.name]);

    writeFileSync(join(dir, CONFIG_FILE), aTypesText(second));
    expect(loadTypes(dir).map((type) => type.name)).toEqual([second.name]);
  });

  it('(error) types.json がない → 復元を促すエラー', () => {
    const dir = tempDir();
    const file = join(dir, 'types.json');
    const attempt = () => loadTypes(dir);
    expect(attempt).toThrow(file);
    expect(attempt).toThrow(/restore it/);
  });

  it.skipIf(process.getuid?.() === 0)('(error) 権限で読めない → 復元を促さないエラー', () => {
    const dir = tempDir();
    const file = join(dir, CONFIG_FILE);
    writeFileSync(file, aTypesText(aTypePolicy()));
    chmodSync(file, 0o000);
    const attempt = () => loadTypes(dir);
    expect(attempt).not.toThrow(/committed/);
    expect(attempt).toThrow(/could not read/);
  });
});

describe('resolveType', () => {
  it('(happy) 名前 → その type', () => {
    const first = aTypePolicy({ name: 'review' });
    const second = aTypePolicy({ name: 'code' });
    const types = parseTypes(aTypesText(first, second));
    expect(resolveType(types, second.name).name).toBe(second.name);
  });

  it('(error) 知らない名前 → エラー', () => {
    const policy = aTypePolicy({ name: 'review' });
    const types = parseTypes(aTypesText(policy));
    expect(() => resolveType(types, 'code')).toThrow(/unknown type: code/);
  });
});

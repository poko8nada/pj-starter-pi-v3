import { describe, expect, it } from 'vitest';
import { aTypePolicy, aTypesText } from '../consult.fixture.ts';
import { parseTypes, resolveType } from './types.ts';

// 設定の解析と型の解決を、本文から試す。ファイルの読み込みは `index.test.ts` が入口で見る。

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

  it('(empty) types が空 → エラー', () => {
    expect(() => parseTypes('{"types": []}')).toThrow(/must not be empty/);
  });

  it('(error) 名前が重複 → エラー', () => {
    const twice = aTypePolicy({ name: 'alpha' });
    expect(() => parseTypes(aTypesText(twice, twice))).toThrow(/duplicated/);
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

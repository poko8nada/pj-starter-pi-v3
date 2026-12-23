import type { Simplify } from '../../../../tooling/mutator/index.ts';

export type Reason = 'changed' | 'regression' | 'critical';

/** 同じ位置にまとめても、判断と記録は変異ごとにできるようにする。 */
export interface Variant {
  readonly key: string;
  readonly column: number;
  readonly gap: string;
  readonly original: string;
  readonly replacement: string;
  readonly coveredByCount: number;
  readonly simplify?: Simplify;
  readonly childProcess?: boolean;
}

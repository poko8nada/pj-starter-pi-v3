/**
 * gap を、この issue が対応するものと、根拠を確認できないものに分ける。
 *
 * 対応対象は二つの根拠のどちらかを持つ。
 * ① 変異のファイルが issue の差分にある。
 * ② その変異を選んだテスト（`selectionReasons`）が、issue の差分にあるテストを指す。
 * どちらも無い gap は参考。無関係と断定せず、accept もしない。
 */

/** 分類に使う項目だけを定義し、他の診断情報は元のオブジェクトに残す。 */
export interface AgentGap {
  readonly key: string;
  readonly file: string;
  readonly gap: string;
  readonly line: number;
}

export interface SelectionReason {
  readonly key: string;
  readonly tests: readonly string[];
}

/** 分類に使う材料 */
export interface ClassifyInput {
  readonly gaps: readonly AgentGap[];
  /** issue の差分にあるファイル。ルートからのパス */
  readonly files: readonly string[];
  /** issue の差分にあるテストのファイル。ルートからのパス */
  readonly tests: readonly string[];
  /** 変異が選ばれた理由 */
  readonly reasons: readonly SelectionReason[];
}

/** 分類の結果 */
export interface Classified {
  readonly actionable: readonly AgentGap[];
  readonly reference: readonly AgentGap[];
}

/**
 * gap を分ける。
 * @param input 分類に使う材料
 * @returns 対応対象と参考
 */
export function classifyGaps(input: ClassifyInput): Classified {
  const files = new Set(input.files);
  const tests = new Set(input.tests);
  const byKey = new Map(input.reasons.map((reason) => [reason.key, reason.tests]));
  const actionable: AgentGap[] = [];
  const reference: AgentGap[] = [];
  for (const gap of input.gaps) {
    if (files.has(gap.file) || selectedByChangedTest(byKey.get(gap.key) ?? [], tests)) {
      actionable.push(gap);
    } else {
      reference.push(gap);
    }
  }
  return { actionable, reference };
}

/**
 * その変異を選んだテストが、issue の差分にあるテストか返す。
 * @param ids 変異を選んだテストの ID
 * @param tests issue の差分にあるテストのファイル
 * @returns 1 つでも指していれば true
 */
function selectedByChangedTest(ids: readonly string[], tests: ReadonlySet<string>): boolean {
  return ids.some((id) => tests.has(testFile(id)));
}

/**
 * テストの ID からファイルを取り出す。ID は `<path>#[project] <title>` の形。
 * @param id テストの ID
 * @returns テストのファイル
 */
function testFile(id: string): string {
  const at = id.indexOf('#');
  return at === -1 ? id : id.slice(0, at);
}

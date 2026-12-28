/**
 * 子 1 体を、ロールに従って最後まで走らせる。
 *
 * 子は `--no-approve --no-skills --no-mcp` で起こし、ロールのツールだけを公開する。
 * 信頼を拒むのでプロジェクトの `.pi` は読まれず、ユーザー（グローバル）の拡張だけが読まれる。
 * 許可は環境変数で渡し（`policy/guard.ts` が読む）、ガードと、専用ワークツリーの子にだけ
 * `quality-gate` を `--extension` で渡す。
 *
 * 会話は、新規でも継続でも同じ `--session <conversations/<名前>.jsonl>` を指す。
 * 新規のパスがなければ pi が作る。
 */

import { fileURLToPath } from 'node:url';
import type { Role } from '../policy/types.ts';
import { modelAttempts, shouldFallback } from './control.ts';
import { runChild, type ProcPorts, type ProcResult } from './proc.ts';

/** 子にだけ読ませるガード */
const GUARD = fileURLToPath(new URL('../policy/guard.ts', import.meta.url));

/** 専用ワークツリーの子にだけ渡す検査 */
const QUALITY_GATE = fileURLToPath(new URL('../../quality-gate/index.ts', import.meta.url));

/** 子 1 体分の走らせ方 */
export interface SubagentJob {
  readonly role: Role;
  /** 子の名前（`<ロール名>-NN`） */
  readonly name: string;
  readonly task: string;
  /** 子の会話のファイル。新規でも継続でも同じものを指す */
  readonly conversation: string;
  readonly cwd: string;
  /** 専用ワークツリーの子か。`quality-gate` を渡すかの判断 */
  readonly isolated: boolean;
  readonly signal: AbortSignal | undefined;
  /** 子に継ぐ環境。起動時のものを渡す */
  readonly env: NodeJS.ProcessEnv;
  /** 入力をパスに取らない道具の名前。親が pi の定義から求める */
  readonly pathless: ReadonlySet<string>;
  readonly onEvent?: (event: unknown) => void;
}

/** 1 体の走り終わり */
export interface SubagentResult extends ProcResult {
  /** 実際に走ったモデル。指定なしなら undefined */
  readonly model: string | undefined;
  /** 何回試したか */
  readonly attempts: number;
}

/** 子に渡す引数。指示は argv に載せない（標準入力へ流す） */
export function childArgs(job: SubagentJob, model: string | undefined): string[] {
  const args = [
    '--mode',
    'json',
    '-p',
    '--name',
    job.name,
    '--session',
    job.conversation,
    '--no-skills',
    '--no-mcp',
    '--no-approve',
  ];
  if (model !== undefined) {
    args.push('--model', model);
  }
  if (job.role.role !== undefined && job.role.role !== '') {
    args.push('--append-system-prompt', job.role.role);
  }
  args.push('--tools', job.role.tools.join(','));
  args.push('--extension', GUARD);
  if (job.isolated) {
    args.push('--extension', QUALITY_GATE);
  }
  return args;
}

/** 子に渡す環境。許可は環境変数で渡す（argv に載せない） */
export function childEnv(
  role: Role,
  base: NodeJS.ProcessEnv,
  pathless: ReadonlySet<string>,
): NodeJS.ProcessEnv {
  return {
    ...base,
    ASSISTANT_POLICY: JSON.stringify({
      paths: role.paths,
      bash: role.bash,
      // 子のガードは、この一覧の道具にパスを要求しない
      pathless: role.tools.filter((tool) => pathless.has(tool)),
    }),
    ASSISTANT_TURNS: String(role.limits.turns),
  };
}

/**
 * モデルの候補を順に試す。作業を始める前の失敗だけ、次の候補に切り替える。
 *
 * 候補を使い切ったら、最後の結果を返す。中断と上限では切り替えない。
 */
export async function runSubagent(job: SubagentJob, ports: ProcPorts): Promise<SubagentResult> {
  const attempts = modelAttempts(job.role.models);
  const env = childEnv(job.role, job.env, job.pathless);
  // 次の試行は前の結果で決まる。並列にはできないので、再帰で順に進む。
  const attemptAt = async (index: number): Promise<SubagentResult> => {
    const model = attempts[index];
    const result = await runChild(
      {
        args: childArgs(job, model),
        cwd: job.cwd,
        env,
        stdin: job.task,
        limits: job.role.limits,
        signal: job.signal,
        ...(job.onEvent === undefined ? {} : { onEvent: job.onEvent }),
      },
      ports,
    );
    const fallback = shouldFallback(
      {
        worked: result.progress.worked,
        failed: result.progress.failed || result.code !== 0,
        aborted: result.aborted,
        stopped: result.stopped,
      },
      index + 1 < attempts.length,
    );
    if (!fallback) {
      return { ...result, model, attempts: index + 1 };
    }
    return attemptAt(index + 1);
  };
  return attemptAt(0);
}

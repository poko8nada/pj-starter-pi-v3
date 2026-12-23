// git を直接起動していないか、TypeScript の AST で静的に検査する。
// 使い方: node tooling/checks/git-check/index.ts [--files] [file...]
// 仕組み: child_process と pi.exec の呼び出しから実行対象が Git と分かるものを探し、許可した起動ファイル以外の違反を報告する。
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { API } from 'typescript/unstable/sync';
import { createVirtualFileSystem } from 'typescript/unstable/fs';
import {
  isCallExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isNamespaceImport,
  isNoSubstitutionTemplateLiteral,
  isPropertyAccessExpression,
  isStringLiteral,
  type CallExpression,
  type ImportDeclaration,
  type Node,
  type SourceFile,
} from 'typescript/unstable/ast';
import { collectFiles, resolveTargets } from '../code-targets/index.ts';

const ALLOWED_FILE = 'tooling/git/exec/index.ts';
const PUBLIC_ENTRY = 'tooling/git/index.ts';
const CHILD_PROCESS_MODULES = new Set(['child_process', 'node:child_process']);
const EXECUTABLE_FUNCTIONS = new Set(['spawn', 'spawnSync', 'execFile', 'execFileSync']);
const SHELL_FUNCTIONS = new Set(['exec', 'execSync']);
const CHILD_PROCESS_FUNCTIONS = new Set([...EXECUTABLE_FUNCTIONS, ...SHELL_FUNCTIONS]);

/** 検査対象のソースファイルである。 */
export interface Source {
  readonly file: string;
  readonly text: string;
}

/** Git の直接起動の違反である。 */
export interface Violation {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly callee: string;
}

/** 検査結果である。 */
export type GitCheckResult =
  | { readonly kind: 'skipped'; readonly output: string }
  | { readonly kind: 'passed'; readonly output: string }
  | { readonly kind: 'violated'; readonly output: string };

/** コマンドライン引数の解析結果である。 */
export interface GitCheckArgs {
  readonly explicit: boolean;
  readonly paths: readonly string[];
}

interface ChildProcessImports {
  readonly named: ReadonlyMap<string, string>;
  readonly namespaces: ReadonlySet<string>;
}

/** 文字列リテラル（テンプレートの置換なしを含む）ならその中身を返す */
function literalText(node: Node | undefined): string | null {
  if (node !== undefined && (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node))) {
    return node.text;
  }
  return null;
}

/** 文字列が git の実行ファイル名かを返す */
function isGitCommandText(value: string): boolean {
  return /(?:^|[\\/])git(?:\.exe)?$/.test(value);
}

/** 第 1 引数が git の実行ファイルかを返す */
function isGitExecutable(node: Node | undefined): boolean {
  const text = literalText(node);
  return text !== null && isGitCommandText(text);
}

/** シェルに渡す文字列のコマンドが git かを返す */
function isShellGit(node: Node | undefined): boolean {
  const text = literalText(node);
  if (text === null) {
    return false;
  }
  return text
    .split(/&&|\|\||[;|\n]/)
    .map((part) => part.trim().split(/\s+/)[0] ?? '')
    .some((word) => isGitCommandText(word));
}

/** child_process から取り込んだ名前（別名を含む）と名前空間を集める */
function collectImports(sourceFile: SourceFile): ChildProcessImports {
  const named = new Map<string, string>();
  const namespaces = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!isImportDeclaration(statement)) {
      continue;
    }
    const importDeclaration: ImportDeclaration = statement;
    const moduleText = literalText(importDeclaration.moduleSpecifier);
    if (moduleText === null || !CHILD_PROCESS_MODULES.has(moduleText)) {
      continue;
    }
    const clause = importDeclaration.importClause;
    if (clause === undefined) {
      continue;
    }
    if (clause.name !== undefined) {
      namespaces.add(clause.name.text);
    }
    const bindings = clause.namedBindings;
    if (bindings === undefined) {
      continue;
    }
    if (isNamespaceImport(bindings)) {
      namespaces.add(bindings.name.text);
    } else if (isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        const imported = element.propertyName ?? element.name;
        if (CHILD_PROCESS_FUNCTIONS.has(imported.text)) {
          named.set(element.name.text, imported.text);
        }
      }
    }
  }
  return { named, namespaces };
}

/** 呼び出しが child_process の関数ならその関数名を返す */
function childProcessFunction(call: CallExpression, imports: ChildProcessImports): string | null {
  const callee = call.expression;
  if (isIdentifier(callee)) {
    return imports.named.get(callee.text) ?? null;
  }
  if (isPropertyAccessExpression(callee) && isIdentifier(callee.expression)) {
    if (
      imports.namespaces.has(callee.expression.text) &&
      CHILD_PROCESS_FUNCTIONS.has(callee.name.text)
    ) {
      return callee.name.text;
    }
  }
  return null;
}

/** 呼び出しが pi.exec かを返す */
function isPiExec(call: CallExpression): boolean {
  const callee = call.expression;
  return (
    isPropertyAccessExpression(callee) &&
    isIdentifier(callee.expression) &&
    callee.expression.text === 'pi' &&
    callee.name.text === 'exec'
  );
}

/** 関数の種類と呼び出しの第 1 引数から Git の直接起動かを返す */
function isDirectGitCall(functionName: string, call: CallExpression): boolean {
  const first = call.arguments[0];
  if (first === undefined) {
    return false;
  }
  if (SHELL_FUNCTIONS.has(functionName)) {
    return isShellGit(first);
  }
  if (EXECUTABLE_FUNCTIONS.has(functionName)) {
    return isGitExecutable(first);
  }
  return false;
}

/** AST を走査し、Git を直接起動する呼び出しを集める */
function findDirectGitCalls(
  sourceFile: SourceFile,
  imports: ChildProcessImports,
): readonly { readonly node: CallExpression; readonly callee: string }[] {
  const found: { readonly node: CallExpression; readonly callee: string }[] = [];
  const visit = (node: Node): void => {
    if (isCallExpression(node)) {
      const call: CallExpression = node;
      const functionName = childProcessFunction(call, imports);
      const gitCall =
        (functionName !== null && isDirectGitCall(functionName, call)) ||
        (isPiExec(call) && isGitExecutable(call.arguments[0]));
      if (gitCall) {
        found.push({ node: call, callee: call.expression.getText(sourceFile) });
      }
    }
    node.forEachChild(visit, undefined);
  };
  sourceFile.forEachChild(visit, undefined);
  return found;
}

/**
 * ソースを TypeScript の AST で解析し、許可した起動ファイル以外での Git の直接起動を返す。
 * @param sources 検査するソースの一覧
 * @returns 違反の一覧
 */
export function analyze(sources: readonly Source[]): readonly Violation[] {
  if (sources.length === 0) {
    return [];
  }
  const virtualFiles: Record<string, string> = {};
  const origins: { readonly virtualFile: string; readonly file: string }[] = [];
  for (const [index, source] of sources.entries()) {
    const name = source.file.replaceAll('\\', '/').replace(/^\/+/, '');
    const virtualFile = `/virtual/${index}/${name}`;
    virtualFiles[virtualFile] = source.text;
    origins.push({ virtualFile, file: source.file });
  }
  const api = new API({ cwd: '/virtual', fs: createVirtualFileSystem(virtualFiles) });
  try {
    const openFiles = origins.map((origin) => origin.virtualFile);
    const snapshot = api.updateSnapshot({ openFiles });
    const violations: Violation[] = [];
    for (const { virtualFile, file } of origins) {
      if (file === ALLOWED_FILE) {
        continue;
      }
      const project = snapshot.getDefaultProjectForFile(virtualFile);
      const sourceFile = project?.program.getSourceFile(virtualFile);
      if (sourceFile === undefined) {
        throw new Error(`failed to parse: ${file}`);
      }
      const imports = collectImports(sourceFile);
      for (const { node, callee } of findDirectGitCalls(sourceFile, imports)) {
        const start = node.getStart(sourceFile);
        const position = sourceFile.getLineAndCharacterOfPosition(start);
        violations.push({
          file,
          line: position.line + 1,
          column: position.character + 1,
          callee,
        });
      }
    }
    violations.sort((a, b) => {
      if (a.file !== b.file) {
        return a.file < b.file ? -1 : 1;
      }
      return a.line - b.line || a.column - b.column;
    });
    return violations;
  } finally {
    api.close();
  }
}

/** コマンドライン引数を解析する。 */
export function parseArgs(argv: readonly string[]): GitCheckArgs {
  let explicit = false;
  const paths: string[] = [];
  for (const arg of argv) {
    if (arg === '--files') {
      explicit = true;
      continue;
    }
    if (arg.startsWith('--')) {
      throw new Error(`unknown argument: ${arg}`);
    }
    paths.push(arg);
  }
  return { explicit, paths };
}

/**
 * 指定したルートと対象で Git の直接起動を検査する。
 * @param root 検査するルートの絶対パス
 * @param targets 全体なら 'all'、指定ファイルならそのパスの一覧
 * @returns 検査結果と表示用の出力
 */
export function runGitCheck(root: string, targets: 'all' | readonly string[]): GitCheckResult {
  const rels = targets === 'all' ? collectFiles(root) : resolveTargets(root, targets);
  const sources: Source[] = [];
  for (const rel of rels) {
    const abs = path.join(root, ...rel.split('/'));
    sources.push({ file: rel, text: fs.readFileSync(abs, 'utf8') });
  }
  const violations = analyze(sources);
  const lines = [`git-check: Direct git launch is not allowed. Use ${PUBLIC_ENTRY}.`];
  for (const violation of violations) {
    lines.push(
      `${violation.file}:${violation.line}:${violation.column}: ${violation.callee} uses git directly; use ${PUBLIC_ENTRY} instead`,
    );
  }
  if (violations.length === 0) {
    lines.push('No findings.');
  }
  lines.push(`git-check: ${rels.length} files, ${violations.length} violations.`);
  const output = lines.join('\n');
  if (rels.length === 0) {
    return { kind: 'skipped', output };
  }
  return { kind: violations.length > 0 ? 'violated' : 'passed', output };
}

/** コマンドライン引数から検査を実行する。 */
export function run(root: string, options: GitCheckArgs): number {
  const targets = options.explicit || options.paths.length > 0 ? options.paths : 'all';
  const result = runGitCheck(root, targets);
  console.log(result.output);
  return result.kind === 'violated' ? 1 : 0;
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2));
    process.exit(run(process.cwd(), options));
  } catch (error) {
    console.error(`git-check: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

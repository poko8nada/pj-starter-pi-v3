// git を直接起動していないか、TypeScript の AST で静的に検査する。
// 使い方: node scripts/checks/git-check/index.mjs [file...]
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
} from 'typescript/unstable/ast';
import { collectFiles, resolveTargets } from '../files.mjs';

const ALLOWED_FILE = 'tooling/git/exec/index.ts';
const PUBLIC_ENTRY = 'tooling/git/index.ts';
const CHILD_PROCESS_MODULES = new Set(['child_process', 'node:child_process']);
const EXECUTABLE_FUNCTIONS = new Set(['spawn', 'spawnSync', 'execFile', 'execFileSync']);
const SHELL_FUNCTIONS = new Set(['exec', 'execSync']);
const CHILD_PROCESS_FUNCTIONS = new Set([...EXECUTABLE_FUNCTIONS, ...SHELL_FUNCTIONS]);

/** 文字列リテラル（テンプレートの置換なしを含む）ならその中身を返す */
function literalText(node) {
  if (node !== undefined && (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node))) {
    return node.text;
  }
  return null;
}

/** 文字列が git の実行ファイル名かを返す */
function isGitCommandText(value) {
  return /(?:^|[\\/])git(?:\.exe)?$/.test(value);
}

/** 第 1 引数が git の実行ファイルかを返す */
function isGitExecutable(node) {
  const text = literalText(node);
  return text !== null && isGitCommandText(text);
}

/** シェルに渡す文字列のコマンドが git かを返す */
function isShellGit(node) {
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
function collectImports(sourceFile) {
  const named = new Map();
  const namespaces = new Set();
  for (const statement of sourceFile.statements) {
    if (!isImportDeclaration(statement)) {
      continue;
    }
    if (!CHILD_PROCESS_MODULES.has(statement.moduleSpecifier.text)) {
      continue;
    }
    const clause = statement.importClause;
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
function childProcessFunction(call, imports) {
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
function isPiExec(call) {
  const callee = call.expression;
  return (
    isPropertyAccessExpression(callee) &&
    isIdentifier(callee.expression) &&
    callee.expression.text === 'pi' &&
    callee.name.text === 'exec'
  );
}

/** 関数の種類と呼び出しの第 1 引数から Git の直接起動かを返す */
function isDirectGitCall(functionName, call) {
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
function findDirectGitCalls(sourceFile, imports) {
  const found = [];
  const visit = (node) => {
    if (isCallExpression(node)) {
      const functionName = childProcessFunction(node, imports);
      const gitCall =
        (functionName !== null && isDirectGitCall(functionName, node)) ||
        (isPiExec(node) && isGitExecutable(node.arguments[0]));
      if (gitCall) {
        found.push({ node, callee: node.expression.getText(sourceFile) });
      }
    }
    node.forEachChild(visit, undefined);
  };
  sourceFile.forEachChild(visit, undefined);
  return found;
}

/**
 * @typedef {{ readonly file: string, readonly text: string }} Source
 * @typedef {{ readonly file: string, readonly line: number, readonly column: number, readonly callee: string }} Violation
 */

/**
 * ソースを TypeScript の AST で解析し、許可した起動ファイル以外での Git の直接起動を返す。
 * @param {readonly Source[]} sources
 * @returns {readonly Violation[]}
 */
export function analyze(sources) {
  if (sources.length === 0) {
    return [];
  }
  const virtualFiles = {};
  const origins = [];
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
    const violations = [];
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

export function parseArgs(argv) {
  const paths = [];
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      throw new Error(`unknown argument: ${arg}`);
    }
    paths.push(arg);
  }
  return { paths };
}

export function run(root, options) {
  const rels = options.paths.length > 0 ? resolveTargets(root, options.paths) : collectFiles(root);
  const sources = [];
  for (const rel of rels) {
    const abs = path.join(root, ...rel.split('/'));
    sources.push({ file: rel, text: fs.readFileSync(abs, 'utf8') });
  }
  const violations = analyze(sources);
  console.log(`git-check: Direct git launch is not allowed. Use ${PUBLIC_ENTRY}.`);
  for (const violation of violations) {
    console.log(
      `${violation.file}:${violation.line}:${violation.column}: ${violation.callee} uses git directly; use ${PUBLIC_ENTRY} instead`,
    );
  }
  if (violations.length === 0) {
    console.log('No findings.');
  }
  console.log(`git-check: ${rels.length} files, ${violations.length} violations.`);
  return violations.length > 0 ? 1 : 0;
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

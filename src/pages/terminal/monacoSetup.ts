import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/editor/editor.api.js";
import "monaco-editor-codicon.css";
import "monaco-editor/editor/browser/coreCommands.js";
import "monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js";
import "monaco-editor/editor/contrib/clipboard/browser/clipboard.js";
import "monaco-editor/editor/contrib/comment/browser/comment.js";
import "monaco-editor/editor/contrib/find/browser/findController.js";
import "monaco-editor/editor/contrib/folding/browser/folding.js";
import "monaco-editor/editor/contrib/indentation/browser/indentation.js";
import "monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js";
import "monaco-editor/editor/contrib/multicursor/browser/multicursor.js";
import "monaco-editor/editor/contrib/rename/browser/rename.js";
import "monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js";
import "monaco-editor/features/find/register.js";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import { registerMonacoModelDisposer } from "./preloadWorkbench";

self.MonacoEnvironment = {
  getWorker() {
    return new editorWorker();
  },
};

loader.config({ monaco });

registerMonacoModelDisposer((uris) => {
  for (const uri of uris) {
    const model = monaco.editor.getModel(monaco.Uri.parse(uri));
    model?.dispose();
  }
});

// 按需懒加载语言语法定义，避免打开工作台时一次性下载并解析全部 21 种语言高亮器
const LANGUAGE_LOADERS: Record<string, () => Promise<unknown>> = {
  c: () => import("monaco-editor/languages/definitions/cpp/register.js"),
  cpp: () => import("monaco-editor/languages/definitions/cpp/register.js"),
  csharp: () => import("monaco-editor/languages/definitions/csharp/register.js"),
  css: () => import("monaco-editor/languages/definitions/css/register.js"),
  dockerfile: () => import("monaco-editor/languages/definitions/dockerfile/register.js"),
  go: () => import("monaco-editor/languages/definitions/go/register.js"),
  html: () => import("monaco-editor/languages/definitions/html/register.js"),
  ini: () => import("monaco-editor/languages/definitions/ini/register.js"),
  java: () => import("monaco-editor/languages/definitions/java/register.js"),
  javascript: () => import("monaco-editor/languages/definitions/javascript/register.js"),
  lua: () => import("monaco-editor/languages/definitions/lua/register.js"),
  markdown: () => import("monaco-editor/languages/definitions/markdown/register.js"),
  php: () => import("monaco-editor/languages/definitions/php/register.js"),
  powershell: () => import("monaco-editor/languages/definitions/powershell/register.js"),
  python: () => import("monaco-editor/languages/definitions/python/register.js"),
  ruby: () => import("monaco-editor/languages/definitions/ruby/register.js"),
  rust: () => import("monaco-editor/languages/definitions/rust/register.js"),
  shell: () => import("monaco-editor/languages/definitions/shell/register.js"),
  sql: () => import("monaco-editor/languages/definitions/sql/register.js"),
  typescript: () => import("monaco-editor/languages/definitions/typescript/register.js"),
  xml: () => import("monaco-editor/languages/definitions/xml/register.js"),
  yaml: () => import("monaco-editor/languages/definitions/yaml/register.js"),
};

const loadedLanguages = new Set<string>(["plaintext"]);
const pendingLanguages = new Map<string, Promise<void>>();

export function ensureMonacoLanguage(language: string): Promise<void> {
  if (!language || loadedLanguages.has(language)) {
    return Promise.resolve();
  }
  const existing = pendingLanguages.get(language);
  if (existing) return existing;
  const load = LANGUAGE_LOADERS[language];
  if (!load) {
    loadedLanguages.add(language);
    return Promise.resolve();
  }
  const promise = load()
    .then(() => {
      loadedLanguages.add(language);
    })
    .catch(() => {
      // 语言语法加载失败时降级为纯文本，不阻断编辑
    })
    .finally(() => {
      pendingLanguages.delete(language);
    });
  pendingLanguages.set(language, promise);
  return promise;
}

export { monaco };

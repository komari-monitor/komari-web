import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/editor/editor.api.js";
import "monaco-editor-codicon.css";
// 同步注册所有受支持语言的轻量 register.js 声明（仅注册 id 与惰性 loader，
// 真正的语法高亮词法定义仍由 Monaco 内置 LazyLanguageLoader 按需加载）。
// 必须在 createModel 之前完成语言注册，否则模型会回退为 plaintext，
// 后续再调用 setModelLanguage 无法可靠触发重新着色。
import "monaco-editor/languages/definitions/cpp/register.js";
import "monaco-editor/languages/definitions/csharp/register.js";
import "monaco-editor/languages/definitions/css/register.js";
import "monaco-editor/languages/definitions/dockerfile/register.js";
import "monaco-editor/languages/definitions/go/register.js";
import "monaco-editor/languages/definitions/html/register.js";
import "monaco-editor/languages/definitions/ini/register.js";
import "monaco-editor/languages/definitions/java/register.js";
import "monaco-editor/languages/definitions/javascript/register.js";
import "monaco-editor/languages/definitions/lua/register.js";
import "monaco-editor/languages/definitions/markdown/register.js";
import "monaco-editor/languages/definitions/php/register.js";
import "monaco-editor/languages/definitions/powershell/register.js";
import "monaco-editor/languages/definitions/python/register.js";
import "monaco-editor/languages/definitions/ruby/register.js";
import "monaco-editor/languages/definitions/rust/register.js";
import "monaco-editor/languages/definitions/shell/register.js";
import "monaco-editor/languages/definitions/sql/register.js";
import "monaco-editor/languages/definitions/typescript/register.js";
import "monaco-editor/languages/definitions/xml/register.js";
import "monaco-editor/languages/definitions/yaml/register.js";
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

// 注册 JSON / JSONC 词法高亮（内置 Monarch 定义，同步可用且无需额外 json.worker）
monaco.languages.register({
  id: "json",
  extensions: [".json", ".jsonc", ".bowerrc", ".jshintrc", ".jscsrc", ".eslintrc", ".babelrc", ".har"],
  aliases: ["JSON", "json", "jsonc"],
  mimetypes: ["application/json"],
});
monaco.languages.setMonarchTokensProvider("json", {
  defaultToken: "",
  tokenPostfix: ".json",
  brackets: [
    { open: "{", close: "}", token: "delimiter.bracket" },
    { open: "[", close: "]", token: "delimiter.array" },
  ],
  keywords: ["true", "false", "null"],
  escapes: /\\(?:["\\/bfnrt]|u[0-9A-Fa-f]{4})/,
  tokenizer: {
    root: [
      { include: "@whitespace" },
      // 属性键："key":
      [/"(?:[^"\\]|\\.)*"(?=\s*:)/, "string.key"],
      // 普通字符串值
      [/"/, "string.value", "@string"],
      [/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/, "number"],
      [/[{}[\]()]/, "@brackets"],
      [/:/, "delimiter.colon"],
      [/,/, "delimiter.comma"],
      [/\b(?:true|false|null)\b/, "keyword"],
    ],
    string: [
      [/[^\\"]+/, "string.value"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/"/, "string.value", "@pop"],
    ],
    whitespace: [
      [/[ \t\r\n]+/, ""],
      [/\/\*/, "comment.block", "@comment"],
      [/\/\/.*$/, "comment.line"],
    ],
    comment: [
      [/[^/*]+/, "comment.block"],
      [/\*\//, "comment.block", "@pop"],
      [/[/*]/, "comment.block"],
    ],
  },
});
monaco.languages.onLanguageEncountered("json", () => {
  monaco.languages.setLanguageConfiguration("json", {
    wordPattern: /(-?\d*\.\d\w*)|([^`~!@#%^&*()\-=+[{\]}\\|;:'",.<>/?\s]+)/g,
    comments: {
      lineComment: "//",
      blockComment: ["/*", "*/"],
    },
    brackets: [
      ["{", "}"],
      ["[", "]"],
    ],
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: '"', close: '"' },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: '"', close: '"' },
    ],
    folding: {
      markers: {
        start: /^\s*\/\/\s*#?region\b/,
        end: /^\s*\/\/\s*#?endregion\b/,
      },
    },
  });
});

registerMonacoModelDisposer((uris) => {
  for (const uri of uris) {
    const model = monaco.editor.getModel(monaco.Uri.parse(uri));
    model?.dispose();
  }
});

export { monaco };

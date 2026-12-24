import Editor, { type OnMount } from "@monaco-editor/react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import { ensureMonacoLanguage, monaco } from "./monacoSetup";

export interface MonacoEditorState {
  hasSelection: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface MonacoEditorHandle {
  revealLine: (line: number, column?: number, focus?: boolean) => void;
  getLineCount: () => number;
  getLineMaxColumn: (line: number) => number;
  triggerAction: (source: string, commandId: string, focus?: boolean) => void;
  setLanguage: (language: string) => void;
  setValue: (value: string) => void;
  getEditorState: () => MonacoEditorState;
}

interface MonacoCodeEditorProps {
  modelPath: string;
  language: string;
  value: string;
  fontFamily: string;
  fontSize?: number;
  showMinimap: boolean;
  tabSize: number;
  wordWrap: boolean;
  initialRevealLine?: number;
  onChange: (value: string) => void;
  onSaveActive: () => void;
  onSaveAll: () => void;
  onSwitchDocument: (direction: number) => void;
  onCursorChange: (line: number, column: number, selectedChars: number) => void;
  onEditorStateChange: (state: MonacoEditorState) => void;
  onContextMenu: (x: number, y: number) => void;
}

const MonacoCodeEditor = forwardRef<MonacoEditorHandle, MonacoCodeEditorProps>(
  function MonacoCodeEditor(
    {
      modelPath,
      language,
      value,
      fontFamily,
      fontSize = 14,
      showMinimap,
      tabSize,
      wordWrap,
      initialRevealLine,
      onChange,
      onSaveActive,
      onSaveAll,
      onSwitchDocument,
      onCursorChange,
      onEditorStateChange,
      onContextMenu,
    },
    ref,
  ) {
    const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
    const callbacksRef = useRef({
      onSaveActive,
      onSaveAll,
      onSwitchDocument,
      onCursorChange,
      onEditorStateChange,
      onContextMenu,
    });
    callbacksRef.current = {
      onSaveActive,
      onSaveAll,
      onSwitchDocument,
      onCursorChange,
      onEditorStateChange,
      onContextMenu,
    };

    const readState = useCallback((): MonacoEditorState => {
      const editor = editorRef.current;
      if (!editor) return { hasSelection: false, canUndo: false, canRedo: false };
      const model = editor.getModel();
      return {
        hasSelection: !editor.getSelection()?.isEmpty(),
        canUndo: typeof model?.canUndo === "function" ? model.canUndo() : false,
        canRedo: typeof model?.canRedo === "function" ? model.canRedo() : false,
      };
    }, []);

    const applyLanguage = useCallback((lang: string) => {
      void ensureMonacoLanguage(lang).then(() => {
        const model = editorRef.current?.getModel();
        if (model && !model.isDisposed()) {
          monaco.editor.setModelLanguage(model, lang);
        }
      });
    }, []);

    useEffect(() => {
      applyLanguage(language);
    }, [applyLanguage, language, modelPath]);

    useImperativeHandle(
      ref,
      () => ({
        revealLine: (line, column = 1, focus = false) => {
          const editor = editorRef.current;
          const model = editor?.getModel();
          if (!editor || !model) return;
          const lineNumber = Math.min(Math.max(1, line), model.getLineCount());
          const col = Math.min(Math.max(1, column), model.getLineMaxColumn(lineNumber));
          editor.setPosition({ lineNumber, column: col });
          editor.revealPositionInCenter({ lineNumber, column: col });
          if (focus) editor.focus();
          callbacksRef.current.onCursorChange(lineNumber, col, 0);
        },
        getLineCount: () => editorRef.current?.getModel()?.getLineCount() ?? 1,
        getLineMaxColumn: (line: number) =>
          editorRef.current?.getModel()?.getLineMaxColumn(line) ?? 1,
        triggerAction: (source, commandId, focus = true) => {
          const editor = editorRef.current;
          if (!editor) return;
          if (focus) editor.focus();
          editor.trigger(source, commandId, null);
        },
        setLanguage: (lang) => {
          applyLanguage(lang);
        },
        setValue: (nextValue) => {
          editorRef.current?.getModel()?.setValue(nextValue);
        },
        getEditorState: readState,
      }),
      [applyLanguage, readState],
    );

    const handleMount = useCallback<OnMount>(
      (editor) => {
        editorRef.current = editor;
        editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () =>
          callbacksRef.current.onSaveActive(),
        );
        editor.addCommand(
          monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyS,
          () => callbacksRef.current.onSaveAll(),
        );
        editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Tab, () =>
          callbacksRef.current.onSwitchDocument(1),
        );
        const reportCursor = () => {
          const pos = editor.getPosition();
          if (!pos) return;
          const sel = editor.getSelection();
          const model = editor.getModel();
          const selectedChars =
            sel && !sel.isEmpty() && model ? model.getValueLengthInRange(sel) : 0;
          callbacksRef.current.onCursorChange(pos.lineNumber, pos.column, selectedChars);
        };
        editor.onDidChangeCursorPosition(reportCursor);
        editor.onDidChangeCursorSelection(() => {
          callbacksRef.current.onEditorStateChange(readState());
          reportCursor();
        });
        editor.onDidChangeModelContent(() => {
          callbacksRef.current.onEditorStateChange(readState());
        });
        callbacksRef.current.onEditorStateChange(readState());
        applyLanguage(language);

        if (initialRevealLine && initialRevealLine > 1) {
          const model = editor.getModel();
          if (model) {
            const lineNumber = Math.min(initialRevealLine, model.getLineCount());
            editor.setPosition({ lineNumber, column: 1 });
            editor.revealPositionInCenter({ lineNumber, column: 1 });
            callbacksRef.current.onCursorChange(lineNumber, 1, 0);
          }
        }

        const editorDom = editor.getDomNode();
        const handleContextMenu = (event: MouseEvent) => {
          event.preventDefault();
          event.stopPropagation();
          callbacksRef.current.onEditorStateChange(readState());
          callbacksRef.current.onContextMenu(event.clientX, event.clientY);
        };
        editorDom?.addEventListener("contextmenu", handleContextMenu);
        editor.onDidDispose(() => {
          editorDom?.removeEventListener("contextmenu", handleContextMenu);
        });
      },
      [applyLanguage, initialRevealLine, language, readState],
    );

    // Keep shared Monaco models synchronized without triggering redundant change echoes.
    useEffect(() => {
      const editor = editorRef.current;
      const model = editor?.getModel();
      if (!editor || !model || model.isDisposed()) return;
      if (model.uri.toString() !== monaco.Uri.parse(modelPath).toString()) return;
      if (model.getValue() !== value) {
        const position = editor.getPosition();
        model.setValue(value);
        if (position) {
          editor.setPosition(position);
        }
      }
    }, [modelPath, value]);

    return (
      <Editor
        height="100%"
        theme="vs-dark"
        path={modelPath}
        language={language}
        value={value}
        keepCurrentModel
        onMount={handleMount}
        onChange={(nextValue) => onChange(nextValue ?? "")}
        options={{
          automaticLayout: true,
          fontFamily,
          fontSize,
          lineHeight: Math.round(fontSize * 1.5),
          minimap: { enabled: showMinimap, renderCharacters: false, maxColumn: 100 },
          overviewRulerBorder: false,
          padding: { top: 8 },
          renderWhitespace: "selection",
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          tabSize,
          wordWrap: wordWrap ? "on" : "off",
          contextmenu: false,
        }}
      />
    );
  },
);

export default MonacoCodeEditor;

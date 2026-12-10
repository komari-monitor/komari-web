let editorDialogPromise: Promise<typeof import("./FileEditorDialog")> | null = null;
let monacoEditorPromise: Promise<typeof import("./MonacoCodeEditor")> | null = null;
let loadedModelDisposer: ((uris: string[]) => void) | null = null;

/**
 * 预加载轻量级工作台外壳（FileEditorDialog 不再捆绑 3MB+ 的 Monaco），
 * 鼠标悬停/打开菜单时触发，点击瞬间几乎零等待。
 */
export function preloadFileEditorDialog() {
  if (!editorDialogPromise) {
    editorDialogPromise = import("./FileEditorDialog").catch((err) => {
      editorDialogPromise = null;
      throw err;
    });
  }
  return editorDialogPromise;
}

/**
 * 后台预热 Monaco 代码编辑器块：在工作台外壳挂载后空闲时拉取，
 * 不阻塞资源管理器、目录搜索与媒体预览的立刻交互。
 */
export function preloadMonacoEditor() {
  if (!monacoEditorPromise) {
    monacoEditorPromise = import("./MonacoCodeEditor").catch((err) => {
      monacoEditorPromise = null;
      throw err;
    });
  }
  return monacoEditorPromise;
}

export function registerMonacoModelDisposer(fn: (uris: string[]) => void) {
  loadedModelDisposer = fn;
}

/**
 * 若 Monaco 已经加载过，释放已关闭标签对应的模型；尚未加载则无须额外拉包。
 */
export function disposeMonacoModelsIfLoaded(uris: string[]) {
  if (uris.length === 0 || !loadedModelDisposer) return;
  loadedModelDisposer(uris);
}

import { DropdownMenu } from "@radix-ui/themes";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowUpDown,
  ArrowUpRight,
  Braces,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Clock,
  Code2,
  Copy,
  Clipboard,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  Files,
  FileText,
  Filter,
  FolderOpen,
  FolderPlus,
  ListTree,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  SaveAll,
  Scissors,
  Search,
  SquareStack,
  SquareTerminal,
  Check,
  Undo2,
  WrapText,
  X,
} from "lucide-react";
import {
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { ReactNode } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useRemoteFileService } from "./useRemoteFileService";
import {
  DEFAULT_TERMINAL_FONT_FAMILY,
  fetchTerminalSettingsFromTheme,
  getCachedTerminalSettings,
  type TerminalSettings,
} from "./terminalDefaults";
import EditorResourceMonitor from "./EditorResourceMonitor";
import EditorTerminalPanel from "./EditorTerminalPanel";
import TerminalBackgroundMedia from "./TerminalBackgroundMedia";
import TerminalDialog from "./TerminalDialog";
import {
  FileContextMenu,
  useContextMenu,
  type ContextMenuItemConfig,
} from "./FileContextMenu";
import RemoteFileTree, { type RemoteFileTreeHandle } from "./RemoteFileTree";
import PathBreadcrumbs from "./PathBreadcrumbs";
import WorkbenchQuickOpen from "./WorkbenchQuickOpen";
import WorkbenchSearchPanel from "./WorkbenchSearchPanel";
import { FileTypeIcon } from "./fileIcons";
import type { FileSortConfig, FileSortField } from "./fileBrowserUtils";
import ConfirmDialog from "./ConfirmDialog";
import { normalizeRemotePath } from "./fileManagerApi";
import { useRemoteFileUpload } from "./useRemoteFileUpload";
import type { ContextMenuPosition } from "./terminalTypes";
import {
  decodeRemoteTextBytes,
  detectRemoteTextEncoding,
  encodeRemoteTextBytes,
  copyTextToClipboard,
  fileDownloadUrl,
  formatClipboardPath,
  fetchOfficePreviewUrl,
  formatFileSize,
  languageFromPath,
  MAX_EDITABLE_FILE_SIZE,
  maxPreviewSizeForFile,
  previewKindForFile,
  remoteDirname,
  remoteBasename,
  REMOTE_TEXT_ENCODINGS,
  resolveSymlinkTargetPath,
  type FilePreviewKind,
  type RemoteFileInfo,
  type RemoteTextEncoding,
} from "./fileManagerApi";
import type { MonacoEditorHandle } from "./MonacoCodeEditor";
import { preloadMonacoEditor } from "./preloadWorkbench";
import type { DesktopShortcut } from "./desktop/desktopIconLayout";
import {
  acquireSharedBuffer,
  emitFileMutation,
  getBufferHolderCount,
  getSharedBuffer,
  hasAnyDirtySharedBuffer,
  releaseSharedBuffer,
  subscribeAllBuffers,
  subscribeFileMutations,
  updateSharedBuffer,
  type FileMutationEvent,
} from "./desktop/editorBufferStore";
import type { DesktopPreferences } from "./desktop/desktopTypes";

const LazyMonacoCodeEditor = lazy(preloadMonacoEditor);
const LazyMarkdownRenderer = lazy(() => import("@/components/MarkdownRenderer"));

const isTextLikeDocumentKind = (
  kind: DocumentKind | FilePreviewKind,
): kind is "text" | "html" | "markdown" =>
  kind === "text" || kind === "html" || kind === "markdown";

type DocumentKind = FilePreviewKind | "too-large" | "error";

interface EditorDocument {
  path: string;
  name: string;
  content: string;
  savedContent: string;
  language: string;
  contentType: string;
  encoding: RemoteTextEncoding;
  sourceBytes?: Uint8Array;
  kind: DocumentKind;
  size: number;
  loading?: boolean;
  errorMessage?: string;
}

interface OutlineItem {
  label: string;
  detail: string;
  line: number;
  level: number;
}

export interface EditorOpenRequest {
  id: string;
  file: RemoteFileInfo | null;
  files?: RemoteFileInfo[];
  line?: number;
  directory?: string | null;
}

interface FileEditorDialogProps {
  open: boolean;
  uuid: string;
  serverName?: string;
  serverOs?: string;
  initialFile: RemoteFileInfo | null;
  initialLine?: number;
  /** 仅打开目录工作区时默认在资源管理器展开该路径 */
  initialDirectory?: string | null;
  refreshToken?: number;
  fontFamily?: string;
  terminalSettings?: TerminalSettings;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
  onChanged?: () => void;
  /** Desktop window mode props */
  windowMode?: boolean;
  windowId?: string;
  isFocusedWindow?: boolean;
  desktopPrefs?: DesktopPreferences;
  openRequest?: EditorOpenRequest | null;
  onTitleChange?: (info: {
    title: string;
    subtitle: string;
    dirty: boolean;
    activePath: string | null;
  }) => void;
  onCloseRequestReady?: (fn: () => void) => void;
  onCreateShortcut?: (shortcut: Omit<DesktopShortcut, "id">) => void;
  onFileMutated?: (event: FileMutationEvent) => void;
}

interface OutlineNode {
  item: OutlineItem;
  key: string;
  children: OutlineNode[];
}

type PendingClose =
  | { kind: "dialog" }
  | { kind: "tab"; path: string }
  | { kind: "tabs"; paths: string[] }
  | null;

interface PendingEncodingReopen {
  path: string;
  encoding: RemoteTextEncoding;
}

const editorIconButton =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center border-0 bg-transparent text-[#bdbdbd] transition-colors hover:bg-[#3a3d41] hover:text-white disabled:opacity-40";

const MIN_DOCK_WIDTH = 180;
const MAX_DOCK_WIDTH = 560;
const MIN_EDITOR_WIDTH = 420;

const supportedLanguages = [
  "plaintext",
  "shell",
  "powershell",
  "javascript",
  "typescript",
  "json",
  "html",
  "css",
  "markdown",
  "go",
  "python",
  "java",
  "c",
  "cpp",
  "csharp",
  "php",
  "ruby",
  "rust",
  "sql",
  "yaml",
  "xml",
];

type StatusMenuKind = "spaces" | "language" | "encoding" | "openWith";

const OPEN_WITH_MODES: Array<{
  kind: FilePreviewKind;
  i18nKey: string;
  fallback: string;
}> = [
  { kind: "text", i18nKey: "file_manager.editor.open_with_modes.text", fallback: "Text" },
  { kind: "html", i18nKey: "file_manager.editor.open_with_modes.html", fallback: "HTML Preview" },
  { kind: "markdown", i18nKey: "file_manager.editor.open_with_modes.markdown", fallback: "Markdown Preview" },
  { kind: "image", i18nKey: "file_manager.editor.open_with_modes.image", fallback: "Image" },
  { kind: "audio", i18nKey: "file_manager.editor.open_with_modes.audio", fallback: "Audio" },
  { kind: "video", i18nKey: "file_manager.editor.open_with_modes.video", fallback: "Video" },
  { kind: "pdf", i18nKey: "file_manager.editor.open_with_modes.pdf", fallback: "PDF" },
  { kind: "office", i18nKey: "file_manager.editor.open_with_modes.office", fallback: "Office" },
];

interface EditorTabItemProps {
  document: EditorDocument;
  active: boolean;
  hasBackground?: boolean;
  onActivate: (path: string) => void;
  onRequestClose: (path: string) => void;
  onContextMenu: (event: ReactMouseEvent<HTMLDivElement>, path: string) => void;
}

const RECENT_FILES_KEY_PREFIX = "komari:workbench:recent:v1:";
const MAX_RECENT_FILES = 16;

function loadRecentFiles(uuid: string): string[] {
  if (!uuid || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`${RECENT_FILES_KEY_PREFIX}${uuid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string").slice(0, MAX_RECENT_FILES)
      : [];
  } catch {
    return [];
  }
}

function saveRecentFiles(uuid: string, paths: string[]) {
  if (!uuid || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${RECENT_FILES_KEY_PREFIX}${uuid}`,
      JSON.stringify(paths.slice(0, MAX_RECENT_FILES)),
    );
  } catch {
    // 忽略隐私模式或配额限制
  }
}

type SidebarView = "explorer" | "search";

const EditorTabItem = ({
  document,
  active,
  hasBackground = false,
  onActivate,
  onRequestClose,
  onContextMenu,
}: EditorTabItemProps) => {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: document.path,
  });
  const dirty = document.content !== document.savedContent;
  const loading = document.loading === true;
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    zIndex: isDragging ? 20 : active ? 3 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group flex h-9 min-w-[120px] max-w-[240px] shrink-0 cursor-pointer items-center gap-2 px-3 text-xs ${
        hasBackground ? "border-r border-white/[0.08]" : "border-r border-[#2b2b2b]"
      } ${
        active
          ? hasBackground
            ? "border-t border-t-[#55a7e0] bg-white/[0.12] text-white"
            : "border-t border-t-[#55a7e0] bg-[#1e1e1e] text-white"
          : hasBackground
            ? "bg-transparent text-[#c8c8c8] hover:bg-white/[0.08]"
            : "bg-[#181818] text-[#969696] hover:bg-[#202020]"
      }`}
      {...attributes}
      {...listeners}
      onClick={() => onActivate(document.path)}
      onAuxClick={(event) => {
        if (event.button === 1) {
          event.preventDefault();
          onRequestClose(document.path);
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu(event, document.path);
      }}
      title={document.path}
    >
      {loading ? (
        <Loader2 size={13} className="shrink-0 animate-spin text-[#55a7e0]" />
      ) : document.kind === "error" ? (
        <Braces size={14} className="shrink-0 text-[#f48771]" />
      ) : document.kind === "too-large" ? (
        <Braces size={14} className="shrink-0 text-[#d19a66]" />
      ) : (
        <FileTypeIcon name={document.name} size={14} />
      )}
      <span className={`min-w-0 flex-1 truncate ${dirty ? "text-[#e5c07b]" : ""}`}>
        {document.name}
      </span>
      <button
        type="button"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] hover:bg-[#3a3d41]"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onRequestClose(document.path);
        }}
        title={t("file_manager.editor.close_file", "Close File")}
      >
        {dirty ? (
          <>
            <span className="h-2 w-2 rounded-full bg-[#e5c07b] group-hover:hidden" />
            <X size={13} className="hidden group-hover:block" />
          </>
        ) : (
          <X
            size={13}
            className={active ? "opacity-80 hover:opacity-100" : "opacity-0 group-hover:opacity-80"}
          />
        )}
      </button>
    </div>
  );
};

type DockSide = "left" | "right";

const buildOutline = (content: string, language: string): OutlineItem[] => {
  const items: OutlineItem[] = [];
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length && items.length < 300; index += 1) {
    const line = lines[index];
    let match: RegExpMatchArray | null = null;
    let detail = "symbol";
    let level = 0;
    const indent = line.match(/^\s*/)?.[0] ?? "";
    if (language === "markdown") {
      match = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*$/);
      if (match) {
        level = match[1].length - 1;
        items.push({ label: match[2], detail: "heading", line: index + 1, level });
        continue;
      }
    }
    if (language === "go") {
      match = line.match(/^\s*(?:func|type)\s+(?:\([^)]*\)\s*)?([A-Za-z_$][\w$]*)/);
      detail = line.trimStart().startsWith("type") ? "type" : "function";
    } else if (language === "python") {
      match = line.match(/^\s*(?:async\s+)?(def|class)\s+([A-Za-z_$][\w$]*)/);
      detail = match?.[1] === "class" ? "class" : "function";
    } else if (["javascript", "typescript"].includes(language)) {
      match = line.match(
        /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)|^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,
      );
      detail = line.includes("class ") ? "class" : "symbol";
    } else if (["c", "cpp", "csharp", "java", "php", "rust"].includes(language)) {
      match = line.match(/^\s*(?:pub\s+|public\s+|private\s+|protected\s+|static\s+|async\s+)*(?:class|struct|enum|interface|fn|function|[\w:<>,[\]*&?]+)\s+([A-Za-z_$][\w$]*)\s*(?:\(|\{|<)/);
      detail = /\b(class|struct|enum|interface)\b/.test(line) ? "type" : "function";
    }
    if (match) {
      const label = match[2] ?? match[1];
      if (label && !["if", "for", "while", "switch", "catch"].includes(label)) {
        level = Math.min(6, Math.floor(indent.replace(/\t/g, "    ").length / 2));
        items.push({ label, detail, line: index + 1, level });
      }
    }
  }
  return items;
};

const buildOutlineTree = (items: OutlineItem[]): OutlineNode[] => {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];

  items.forEach((item, index) => {
    const node: OutlineNode = {
      item,
      key: `${index}-${item.line}-${item.label}`,
      children: [],
    };
    while (stack.length > 0 && stack[stack.length - 1].item.level >= item.level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  });

  return roots;
};

interface CursorPosition {
  line: number;
  column: number;
  selectedChars: number;
}

interface CursorStore {
  getSnapshot: () => CursorPosition;
  set: (line: number, column: number, selectedChars?: number) => void;
  subscribe: (listener: () => void) => () => void;
}

function createCursorStore(): CursorStore {
  let current: CursorPosition = { line: 1, column: 1, selectedChars: 0 };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    set: (line: number, column: number, selectedChars = current.selectedChars) => {
      if (
        current.line === line &&
        current.column === column &&
        current.selectedChars === selectedChars
      ) {
        return;
      }
      current = { line, column, selectedChars };
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// 仅状态栏行/列指示器订阅光标位置，避免每次键入或移动光标重渲染整个编辑器弹窗
const EditorCursorStatus = memo(function EditorCursorStatus({
  store,
  onClick,
  title,
}: {
  store: CursorStore;
  onClick: () => void;
  title: string;
}) {
  const { t } = useTranslation();
  const cursor = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return (
    <button
      type="button"
      className="mr-2 h-6 shrink-0 whitespace-nowrap border-0 bg-transparent px-1 text-[11px] tabular-nums text-white hover:bg-black/25"
      onClick={onClick}
      title={title}
    >
      Ln {cursor.line}, Col {cursor.column}
      {cursor.selectedChars > 0
        ? ` (${t("file_manager.editor.selected_chars", {
            count: cursor.selectedChars,
            defaultValue: `${cursor.selectedChars} selected`,
          })})`
        : ""}
    </button>
  );
});

const FileEditorDialog = ({
  open,
  uuid,
  serverName,
  serverOs,
  initialFile,
  initialLine = 1,
  initialDirectory = null,
  refreshToken = 0,
  fontFamily: fontFamilyProp,
  terminalSettings: terminalSettingsProp,
  onOpenChange,
  onSaved,
  onChanged,
  windowMode = false,
  windowId,
  isFocusedWindow = true,
  desktopPrefs,
  openRequest = null,
  onTitleChange,
  onCloseRequestReady,
  onCreateShortcut,
  onFileMutated,
}: FileEditorDialogProps) => {
  const { t } = useTranslation();
  const autoHolderId = useId();
  const holderId = windowId || `editor-dialog-${autoHolderId}`;
  const fileService = useRemoteFileService(uuid);
  const [loadedTerminalSettings, setLoadedTerminalSettings] = useState<TerminalSettings>(
    () => terminalSettingsProp ?? getCachedTerminalSettings(),
  );
  useEffect(() => {
    if (!open || terminalSettingsProp) return;
    let mounted = true;
    void fetchTerminalSettingsFromTheme()
      .then((loaded) => {
        if (mounted) setLoadedTerminalSettings(loaded);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [open, terminalSettingsProp]);
  const resolvedSettings = terminalSettingsProp ?? loadedTerminalSettings;
  const fontFamily =
    (desktopPrefs?.editorFontFamily?.trim() || "") ||
    fontFamilyProp ||
    resolvedSettings.fontFamily ||
    DEFAULT_TERMINAL_FONT_FAMILY;
  const editorFontSize = desktopPrefs?.editorFontSize ?? 14;
  const backgroundUrl = resolvedSettings.backgroundUrl.trim();
  const hasBackground = Boolean(backgroundUrl);
  const { uploadBlob: uploadEditorBlob } = useRemoteFileUpload(uuid, () => undefined, { silent: true });
  const [openPaths, setOpenPaths] = useState<string[]>([]);
  const [bufferTick, setBufferTick] = useState(0);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [pendingClose, setPendingClose] = useState<PendingClose>(null);
  const [pendingEncodingReopen, setPendingEncodingReopen] = useState<PendingEncodingReopen | null>(null);
  const [initialRevealDismissed, setInitialRevealDismissed] = useState(false);
  const [savingPaths, setSavingPaths] = useState<Set<string>>(new Set());
  const [fullscreen, setFullscreen] = useState(false);
  const [showExplorer, setShowExplorer] = useState(
    () => (initialFile && windowMode ? false : desktopPrefs?.editorShowExplorer ?? true),
  );
  const [sidebarView, setSidebarView] = useState<SidebarView>("explorer");
  const [searchFocusTrigger, setSearchFocusTrigger] = useState(0);
  const [showOpenEditors, setShowOpenEditors] = useState(true);
  const [showHiddenFiles, setShowHiddenFiles] = useState(
    desktopPrefs?.filesShowHidden ?? true,
  );
  const [treeSort, setTreeSort] = useState<FileSortConfig>(() =>
    desktopPrefs
      ? { field: desktopPrefs.filesSortField, direction: desktopPrefs.filesSortDirection }
      : { field: "name", direction: "asc" },
  );
  const [treeFilterOpen, setTreeFilterOpen] = useState(false);
  const [treeFilter, setTreeFilter] = useState("");
  const [recentFiles, setRecentFiles] = useState<string[]>(() => loadRecentFiles(uuid));
  const [showOutline, setShowOutline] = useState(
    desktopPrefs?.editorShowOutline ?? true,
  );
  const [outlineFilter, setOutlineFilter] = useState("");
  const [outlineCollapsed, setOutlineCollapsed] = useState<Set<string>>(new Set());
  const [showMinimap, setShowMinimap] = useState(
    desktopPrefs?.editorShowMinimap ?? true,
  );
  const [wordWrap, setWordWrap] = useState(
    desktopPrefs?.editorWordWrap ?? false,
  );
  const [tabSize, setTabSize] = useState<number>(
    desktopPrefs?.editorTabSize ?? 2,
  );
  const [containerWidth, setContainerWidth] = useState(1200);
  const resolvedInitialRoot = normalizeRemotePath(
    initialDirectory || desktopPrefs?.editorDefaultRootDir || "/",
  );
  const [activeDirectory, setActiveDirectory] = useState<string | null>(resolvedInitialRoot);
  const [rootEditing, setRootEditing] = useState(false);
  const [rootDraft, setRootDraft] = useState(resolvedInitialRoot);
  const editorRootDir = normalizeRemotePath(activeDirectory || desktopPrefs?.editorDefaultRootDir || "/");

  useEffect(() => {
    setRootDraft(editorRootDir);
  }, [editorRootDir]);

  const commitRootDir = useCallback((raw: string) => {
    const cleaned = raw.trim();
    const next = cleaned ? normalizeRemotePath(cleaned) : "/";
    setActiveDirectory(next);
    setRootDraft(next);
    setRootEditing(false);
  }, []);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [tabContextPath, setTabContextPath] = useState<string | null>(null);
  const [textContextMenu, setTextContextMenu] = useState<ContextMenuPosition | null>(null);
  const [statusMenuKind, setStatusMenuKind] = useState<StatusMenuKind | null>(null);
  const [quickOpenOpen, setQuickOpenOpen] = useState(false);
  const [quickOpenInitialQuery, setQuickOpenInitialQuery] = useState("");
  const [positionOpen, setPositionOpen] = useState(false);
  const [positionLine, setPositionLine] = useState("1");
  const [positionColumn, setPositionColumn] = useState("1");
  const [officePreviewSrc, setOfficePreviewSrc] = useState<string | null>(null);
  const [officePreviewError, setOfficePreviewError] = useState<string | null>(null);
  const [htmlPreviewNonce, setHtmlPreviewNonce] = useState(0);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalMounted, setTerminalMounted] = useState(false);
  const treeRef = useRef<RemoteFileTreeHandle | null>(null);
  useEffect(() => {
    if (terminalOpen) {
      setTerminalMounted(true);
    }
  }, [terminalOpen]);
  useEffect(() => {
    setTerminalOpen(false);
    setTerminalMounted(false);
    setRecentFiles(loadRecentFiles(uuid));
    setTreeFilter("");
    setTreeFilterOpen(false);
    setOutlineFilter("");
  }, [uuid]);
  const [explorerWidth, setExplorerWidth] = useState(250);
  const [outlineWidth, setOutlineWidth] = useState(230);
  const cursorStore = useMemo(() => createCursorStore(), []);
  const editorRef = useRef<MonacoEditorHandle | null>(null);
  const pendingRevealLineRef = useRef<number>(1);
  // 工作台外壳打开后在空闲时后台预热 Monaco，避免阻塞首屏打开，同时让用户点开文本文件时几乎秒开
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      void preloadMonacoEditor();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [open]);
  // Subscribe to shared editor buffers so edits/saves/renames sync across windows viewing the same path.
  useEffect(() => {
    return subscribeAllBuffers(() => {
      setBufferTick((tick) => tick + 1);
    });
  }, []);

  // Derive this window's document list from shared buffers + ordered local tab list.
  const openPathsRef = useRef<string[]>([]);
  openPathsRef.current = openPaths;
  const documents = useMemo<EditorDocument[]>(() => {
    void bufferTick;
    const list: EditorDocument[] = [];
    for (const path of openPaths) {
      const buf = getSharedBuffer(uuid, path);
      if (buf) {
        list.push(buf);
      }
    }
    return list;
  }, [bufferTick, openPaths, uuid]);

  // Compatibility setter that routes document mutations to shared buffers and local tab order.
  const setDocuments = useCallback(
    (
      updater:
        | EditorDocument[]
        | ((current: EditorDocument[]) => EditorDocument[]),
    ) => {
      const currentDocs: EditorDocument[] = [];
      for (const p of openPathsRef.current) {
        const b = getSharedBuffer(uuid, p);
        if (b) currentDocs.push(b);
      }
      const nextDocs = typeof updater === "function" ? updater(currentDocs) : updater;
      const nextPaths = Array.from(new Set(nextDocs.map((d) => normalizeRemotePath(d.path))));

      for (const doc of nextDocs) {
        const normPath = normalizeRemotePath(doc.path);
        const existing = getSharedBuffer(uuid, normPath);
        if (!existing) {
          acquireSharedBuffer(holderId, uuid, normPath, {
            name: doc.name,
            content: doc.content,
            savedContent: doc.savedContent,
            language: doc.language,
            contentType: doc.contentType,
            encoding: doc.encoding,
            sourceBytes: doc.sourceBytes,
            kind: doc.kind,
            size: doc.size,
            loading: doc.loading,
            errorMessage: doc.errorMessage,
          });
        } else if (
          existing.content !== doc.content ||
          existing.savedContent !== doc.savedContent ||
          existing.language !== doc.language ||
          existing.contentType !== doc.contentType ||
          existing.encoding !== doc.encoding ||
          existing.sourceBytes !== doc.sourceBytes ||
          existing.kind !== doc.kind ||
          existing.size !== doc.size ||
          existing.loading !== doc.loading ||
          existing.errorMessage !== doc.errorMessage ||
          existing.name !== doc.name
        ) {
          updateSharedBuffer(uuid, normPath, () => ({
            ...existing,
            name: doc.name,
            content: doc.content,
            savedContent: doc.savedContent,
            language: doc.language,
            contentType: doc.contentType,
            encoding: doc.encoding,
            sourceBytes: doc.sourceBytes,
            kind: doc.kind,
            size: doc.size,
            loading: doc.loading,
            errorMessage: doc.errorMessage,
          }));
        }
      }

      const prevOrder = openPathsRef.current;
      const orderChanged =
        prevOrder.length !== nextPaths.length ||
        prevOrder.some((p, i) => p !== nextPaths[i]);
      if (orderChanged) {
        openPathsRef.current = nextPaths;
        setOpenPaths(nextPaths);
      }
      setBufferTick((tick) => tick + 1);
    },
    [holderId, uuid],
  );

  // Release all shared buffer references held by this window when it truly unmounts.
  // Also reset open guards so React StrictMode simulated unmount/remount cleanly re-opens files.
  const uuidRef = useRef(uuid);
  uuidRef.current = uuid;
  const openedInitialRef = useRef("");
  const lastOpenRequestIdRef = useRef<string | null>(null);
  const openingPathsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const openingPaths = openingPathsRef.current;
    return () => {
      openedInitialRef.current = "";
      lastOpenRequestIdRef.current = null;
      openingPaths.clear();
      for (const p of openPathsRef.current) {
        releaseSharedBuffer(holderId, uuidRef.current, p);
      }
    };
  }, [holderId]);

  const programmaticEditorValueRef = useRef<string | null>(null);
  const documentsRef = useRef<EditorDocument[]>([]);
  const activePathRef = useRef<string | null>(null);
  const openModeRequestTokenRef = useRef<Map<string, number>>(new Map());
  const savingPathsRef = useRef<Set<string>>(new Set());
  const openChangeRef = useRef(onOpenChange);
  const saveActiveRef = useRef<() => void>(() => {});
  const saveAllRef = useRef<() => void>(() => {});
  documentsRef.current = documents;
  activePathRef.current = activePath;
  openChangeRef.current = onOpenChange;
  const dockRowRef = useRef<HTMLDivElement | null>(null);
  const tabStripRef = useRef<HTMLDivElement | null>(null);
  const dockResizeRef = useRef<{
    side: DockSide;
    pointerId: number;
    startX: number;
    startWidth: number;
    maxWidth: number;
  } | null>(null);
  const { contextMenuPosition, contextMenuOpen, openContextMenu, closeContextMenu } = useContextMenu();
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
  );

  const activeDocument = useMemo(
    () => documents.find((document) => document.path === activePath) ?? null,
    [activePath, documents],
  );
  const dirtyDocuments = useMemo(
    () => documents.filter((document) => document.content !== document.savedContent),
    [documents],
  );
  const outline = useMemo(
    () =>
      activeDocument?.kind === "text"
        ? buildOutline(activeDocument.content, activeDocument.language)
        : [],
    [activeDocument],
  );
  const filteredOutline = useMemo(() => {
    const q = outlineFilter.trim().toLowerCase();
    if (!q) return outline;
    return outline.filter((item) => item.label.toLowerCase().includes(q));
  }, [outline, outlineFilter]);
  const outlineTree = useMemo(() => buildOutlineTree(filteredOutline), [filteredOutline]);

  const recordRecentFile = useCallback(
    (path: string) => {
      const normalized = normalizeRemotePath(path);
      if (!normalized || normalized === "/") return;
      setRecentFiles((current) => {
        const next = [normalized, ...current.filter((item) => item !== normalized)].slice(
          0,
          MAX_RECENT_FILES,
        );
        saveRecentFiles(uuid, next);
        return next;
      });
    },
    [uuid],
  );

  const openQuickPalette = useCallback((initial = "") => {
    setQuickOpenInitialQuery(initial);
    setQuickOpenOpen(true);
  }, []);

  useEffect(() => {
    setOutlineCollapsed(new Set());
  }, [activePath]);

  /**
   * Load remote bytes for `path` and decode them into the document's text buffer.
   * Guarded by a per-path monotonic token so switching viewer modes mid-flight drops stale reads.
   */
  const loadDocumentAsText = useCallback(
    async (rawPath: string, line = 1, targetKind: "text" | "html" | "markdown" = "text") => {
      const path = normalizeRemotePath(rawPath);
      const token = (openModeRequestTokenRef.current.get(path) ?? 0) + 1;
      openModeRequestTokenRef.current.set(path, token);
      try {
        const result = await fileService.read(path);
        if (openModeRequestTokenRef.current.get(path) !== token) {
          return;
        }
        const sourceBytes = result.bytes;
        const encoding = detectRemoteTextEncoding(sourceBytes);
        const content = decodeRemoteTextBytes(sourceBytes, encoding);
        setDocuments((current) =>
          current.map((item) =>
            normalizeRemotePath(item.path) === path
              ? {
                  ...item,
                  path,
                  content,
                  savedContent: content,
                  contentType: result.content_type,
                  encoding,
                  sourceBytes,
                  kind: targetKind,
                  language: item.sourceBytes ? item.language : languageFromPath(path),
                  size: result.size,
                  loading: false,
                  errorMessage: undefined,
                }
              : item,
          ),
        );
        if (targetKind === "text" && normalizeRemotePath(activePathRef.current ?? "") === path) {
          pendingRevealLineRef.current = line;
          window.setTimeout(() => {
            editorRef.current?.revealLine(line, 1);
          }, 60);
        }
      } catch (error) {
        if (openModeRequestTokenRef.current.get(path) !== token) {
          return;
        }
        const message =
          error instanceof Error
            ? error.message
            : t("file_manager.load_failed", "Failed to load file");
        const sizeLimitError = /exceeds.*limit|too large|too_big/i.test(message);
        setDocuments((current) =>
          current.map((item) =>
            normalizeRemotePath(item.path) === path
              ? {
                  ...item,
                  path,
                  kind: sizeLimitError ? "too-large" : "error",
                  loading: false,
                  errorMessage: message,
                }
              : item,
          ),
        );
        toast.error(message);
      }
    },
    [fileService, setDocuments, t],
  );

  const openFile = useCallback(
    async (file: RemoteFileInfo, line = 1, depth = 0) => {
      if (file.is_dir) return;
      if (file.is_symlink && file.target) {
        const targetPath = resolveSymlinkTargetPath(file);
        if (!targetPath || openingPathsRef.current.has(targetPath)) return;
        if (depth > 4) return;
        try {
          const target = await fileService.stat(targetPath);
          await openFile(target, line, depth + 1);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : t("file_manager.load_failed", "Failed to load file"));
        }
        return;
      }
      const normalizedPath = normalizeRemotePath(file.path);
      if (openingPathsRef.current.has(normalizedPath)) return;
      recordRecentFile(normalizedPath);
      const existingDoc = getSharedBuffer(uuid, normalizedPath);
      const existingInWindow = openPathsRef.current.includes(normalizedPath) && Boolean(existingDoc);
      if (existingInWindow) {
        setActivePath(normalizedPath);
        pendingRevealLineRef.current = line;
        window.setTimeout(() => {
          editorRef.current?.revealLine(line, 1);
        }, 0);
        return;
      }

      // If another editor window already holds this buffer open, reuse the shared buffer immediately!
      const sharedExisting = getSharedBuffer(uuid, normalizedPath);
      if (sharedExisting) {
        acquireSharedBuffer(holderId, uuid, normalizedPath, {
          name: sharedExisting.name,
          content: sharedExisting.content,
          savedContent: sharedExisting.savedContent,
          language: sharedExisting.language,
          contentType: sharedExisting.contentType,
          encoding: sharedExisting.encoding,
          sourceBytes: sharedExisting.sourceBytes,
          kind: sharedExisting.kind,
          size: sharedExisting.size,
          loading: sharedExisting.loading,
          errorMessage: sharedExisting.errorMessage,
        });
        setOpenPaths((current) =>
          current.includes(normalizedPath) ? current : [...current, normalizedPath],
        );
        setActivePath(normalizedPath);
        pendingRevealLineRef.current = line;
        window.setTimeout(() => {
          editorRef.current?.revealLine(line, 1);
        }, 0);
        return;
      }
      const maxPreviewSize = maxPreviewSizeForFile(normalizedPath);
      if (file.size > maxPreviewSize) {
        const document: EditorDocument = {
          path: normalizedPath,
          name: file.name || remoteBasename(normalizedPath),
          content: "",
          savedContent: "",
          language: "plaintext",
          contentType: "",
          encoding: "utf-8",
          kind: "too-large",
          size: file.size,
        };
        setDocuments((current) =>
          current.some((item) => normalizeRemotePath(item.path) === normalizedPath)
            ? current.map((item) => (normalizeRemotePath(item.path) === normalizedPath ? document : item))
            : [...current, document],
        );
        setActivePath(normalizedPath);
        return;
      }

      openingPathsRef.current.add(normalizedPath);
      try {
        const extensionKind = previewKindForFile(normalizedPath);
        if (extensionKind !== "text") {
          const document: EditorDocument = {
            path: normalizedPath,
            name: file.name || remoteBasename(normalizedPath),
            content: "",
            savedContent: "",
            language: "plaintext",
            contentType: "",
            encoding: "utf-8",
            kind: extensionKind,
            size: file.size,
          };
          setDocuments((current) =>
            current.some((item) => normalizeRemotePath(item.path) === normalizedPath)
              ? current.map((item) => (normalizeRemotePath(item.path) === normalizedPath ? document : item))
              : [...current, document],
          );
          setActivePath(normalizedPath);
          return;
        }

        const placeholder: EditorDocument = {
          path: normalizedPath,
          name: file.name || remoteBasename(normalizedPath),
          content: "",
          savedContent: "",
          language: languageFromPath(normalizedPath),
          contentType: "",
          encoding: "utf-8",
          kind: "text",
          size: file.size,
          loading: true,
        };
        setDocuments((current) =>
          current.some((item) => normalizeRemotePath(item.path) === normalizedPath)
            ? current.map((item) => (normalizeRemotePath(item.path) === normalizedPath ? placeholder : item))
            : [...current, placeholder],
        );
        setActivePath(normalizedPath);

        await loadDocumentAsText(normalizedPath, line);
      } finally {
        openingPathsRef.current.delete(normalizedPath);
      }
    },
    [fileService, holderId, loadDocumentAsText, recordRecentFile, setDocuments, t, uuid],
  );

  useEffect(() => {
    if (!open || !initialFile) return;
    const key = `${uuid}:${initialFile.path}:${initialLine}`;
    if (openedInitialRef.current === key) return;
    openedInitialRef.current = key;
    void openFile(initialFile, initialLine);
  }, [initialFile, initialLine, open, openFile, uuid]);

  useEffect(() => {
    if (!open) {
      openedInitialRef.current = "";
    }
    setInitialRevealDismissed(false);
  }, [initialFile?.path, open, uuid]);

  // Sync live editor preference changes from Settings app
  const prevPrefsRef = useRef(desktopPrefs);
  useEffect(() => {
    const prev = prevPrefsRef.current;
    prevPrefsRef.current = desktopPrefs;
    if (!desktopPrefs || !prev) return;
    if (prev.editorTabSize !== desktopPrefs.editorTabSize) {
      setTabSize(desktopPrefs.editorTabSize);
    }
    if (prev.editorWordWrap !== desktopPrefs.editorWordWrap) {
      setWordWrap(desktopPrefs.editorWordWrap);
    }
    if (prev.editorShowMinimap !== desktopPrefs.editorShowMinimap) {
      setShowMinimap(desktopPrefs.editorShowMinimap);
    }
    if (prev.editorShowExplorer !== desktopPrefs.editorShowExplorer) {
      setShowExplorer(desktopPrefs.editorShowExplorer);
    }
    if (prev.editorShowOutline !== desktopPrefs.editorShowOutline) {
      setShowOutline(desktopPrefs.editorShowOutline);
    }
  }, [desktopPrefs]);

  // Keep editor layout container-relative (instead of viewport breakpoints)
  useEffect(() => {
    const el = dockRowRef.current;
    if (!el) return;
    const measure = () => setContainerWidth(el.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [open]);

  // Handle pushed open requests from File Manager (reusing existing editor window)
  useEffect(() => {
    if (!open || !openRequest || lastOpenRequestIdRef.current === openRequest.id) return;
    lastOpenRequestIdRef.current = openRequest.id;
    if (openRequest.directory) {
      setActiveDirectory(openRequest.directory);
    }
    if (openRequest.files && openRequest.files.length > 0) {
      for (const item of openRequest.files) {
        if (!item.is_dir) {
          void openFile(item, openRequest.line ?? 1);
        }
      }
    } else if (openRequest.file) {
      void openFile(openRequest.file, openRequest.line ?? 1);
    }
  }, [open, openFile, openRequest]);

  // Sync window title, subtitle, and dirty status to desktop window frame (deduped via ref)
  const onTitleChangeRef = useRef(onTitleChange);
  onTitleChangeRef.current = onTitleChange;
  const lastTitleSigRef = useRef("");
  const currentEditorTitle = activeDocument?.name || t("file_manager.editor.title", "File editor");
  const currentEditorSubtitle = activeDocument?.path || activeDirectory || serverName || uuid;
  const currentEditorDirty = documents.some((doc) => doc.content !== doc.savedContent);

  useEffect(() => {
    if (!windowMode || !onTitleChangeRef.current) return;
    const sig = `${currentEditorTitle}|${currentEditorSubtitle}|${currentEditorDirty ? 1 : 0}|${activePath ?? ""}`;
    if (lastTitleSigRef.current === sig) return;
    lastTitleSigRef.current = sig;
    onTitleChangeRef.current({
      title: currentEditorTitle,
      subtitle: currentEditorSubtitle,
      dirty: currentEditorDirty,
      activePath,
    });
  }, [activePath, currentEditorDirty, currentEditorSubtitle, currentEditorTitle, windowMode]);

  // Subscribe to cross-window file mutations on the same server
  useEffect(() => {
    return subscribeFileMutations((event) => {
      if (event.uuid !== uuid) return;
      if (event.type === "renamed") {
        const normalizedSource = normalizeRemotePath(event.source);
        const normalizedDestination = normalizeRemotePath(event.destination);
        const sourcePrefix = normalizedSource.endsWith("/")
          ? normalizedSource
          : `${normalizedSource}/`;
        setOpenPaths((current) => {
          let changed = false;
          const next = current.map((p) => {
            if (p === normalizedSource || p.startsWith(sourcePrefix)) {
              changed = true;
              const suffix = p.slice(normalizedSource.length);
              return normalizeRemotePath(`${normalizedDestination}${suffix}`);
            }
            return p;
          });
          return changed ? next : current;
        });
        setActivePath((active) => {
          if (!active) return active;
          if (active === normalizedSource || active.startsWith(sourcePrefix)) {
            const suffix = active.slice(normalizedSource.length);
            return normalizeRemotePath(`${normalizedDestination}${suffix}`);
          }
          return active;
        });
        treeRef.current?.refreshAll();
      } else if (event.type === "removed") {
        const normalizedRemoved = event.paths.map(normalizeRemotePath);
        const prefixes = normalizedRemoved.map((p) => (p.endsWith("/") ? p : `${p}/`));
        const matches = (target: string) =>
          normalizedRemoved.includes(target) ||
          prefixes.some((prefix) => target.startsWith(prefix));
        setOpenPaths((current) => {
          const next = current.filter((p) => !matches(p));
          if (next.length !== current.length) {
            setActivePath((active) => {
              if (!active || !matches(active)) return active;
              const idx = current.indexOf(active);
              return next[Math.min(Math.max(idx, 0), next.length - 1)] ?? null;
            });
            return next;
          }
          return current;
        });
        treeRef.current?.refreshAll();
      } else if (event.sourceWindowId !== holderId) {
        treeRef.current?.refreshAll();
      }
    });
  }, [holderId, uuid]);

  useEffect(() => {
    if (!open || windowMode || typeof window === "undefined") return;
    const root = window.document.documentElement;
    root.style.setProperty("--km-editor-font-family", fontFamily);
    return () => {
      root.style.removeProperty("--km-editor-font-family");
    };
  }, [open, fontFamily, windowMode]);

  const saveDocument = useCallback(
    async (path: string, encodingOverride?: RemoteTextEncoding) => {
      const document = documentsRef.current.find((item) => item.path === path);
      if (
        !document ||
        (!isTextLikeDocumentKind(document.kind) && document.content === document.savedContent)
      ) {
        return true;
      }
      const targetEncoding = encodingOverride ?? document.encoding;
      const dirty = document.content !== document.savedContent;
      if (!dirty && encodingOverride === undefined) return true;
      if (savingPathsRef.current.has(path)) {
        return false;
      }
      const contentToSave = document.content;
      savingPathsRef.current.add(path);
      setSavingPaths((current) => new Set(current).add(path));
      try {
        const encodedBytes = await encodeRemoteTextBytes(contentToSave, targetEncoding);
        const uploaded = await uploadEditorBlob(
          new Blob([encodedBytes], { type: "application/octet-stream" }),
          path,
          { silent: true },
        );
        if (!uploaded) return false;
        setDocuments((current) =>
          current.map((item) =>
            item.path === path
              ? {
                  ...item,
                  encoding: targetEncoding,
                  sourceBytes: encodedBytes,
                  size: encodedBytes.byteLength,
                  ...(item.content === contentToSave ? { savedContent: contentToSave } : {}),
                }
              : item,
          ),
        );
        emitFileMutation({ type: "saved", uuid, path, sourceWindowId: holderId });
        onFileMutated?.({ type: "saved", uuid, path, sourceWindowId: holderId });
        onSaved?.();
        toast.success(t("file_manager.editor.saved", "File saved"));
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("file_manager.save_failed", "Failed to save file"));
        return false;
      } finally {
        savingPathsRef.current.delete(path);
        setSavingPaths((current) => {
          const next = new Set(current);
          next.delete(path);
          return next;
        });
      }
    },
    [holderId, onFileMutated, onSaved, setDocuments, t, uploadEditorBlob, uuid],
  );

  const saveActive = useCallback(async () => {
    if (activePathRef.current) {
      await saveDocument(activePathRef.current);
    }
  }, [saveDocument]);

  const saveAll = useCallback(async () => {
    for (const document of documentsRef.current) {
      if (document.content !== document.savedContent) {
        const saved = await saveDocument(document.path);
        if (!saved) return false;
      }
    }
    return true;
  }, [saveDocument]);

  const closeDocumentsNow = useCallback((paths: string[]) => {
    const pathSet = new Set(paths.map(normalizeRemotePath));
    if (initialFile && pathSet.has(normalizeRemotePath(initialFile.path))) {
      setInitialRevealDismissed(true);
    }
    for (const path of pathSet) {
      openModeRequestTokenRef.current.delete(path);
    }
    const currentPaths = openPathsRef.current;
    const nextPaths = currentPaths.filter((p) => !pathSet.has(p));
    openPathsRef.current = nextPaths;
    setOpenPaths(nextPaths);
    const active = activePathRef.current;
    if (nextPaths.length > 0 && active && pathSet.has(normalizeRemotePath(active))) {
      const index = currentPaths.findIndex((p) => p === normalizeRemotePath(active));
      setActivePath(nextPaths[Math.min(Math.max(index, 0), nextPaths.length - 1)] ?? null);
    } else if (nextPaths.length === 0) {
      setActivePath(null);
      setPendingClose(null);
      setTabContextPath(null);
      closeContextMenu();
    }
    // Release shared buffer refs — Monaco models are only disposed when NO window holds them!
    for (const path of pathSet) {
      releaseSharedBuffer(holderId, uuid, path);
    }
  }, [closeContextMenu, holderId, initialFile, uuid]);

  const closeDocumentNow = useCallback(
    (path: string) => closeDocumentsNow([path]),
    [closeDocumentsNow],
  );

  const handleFileRenamed = useCallback((source: string, destination: string) => {
    emitFileMutation({ type: "renamed", uuid, source, destination, sourceWindowId: holderId });
    onFileMutated?.({ type: "renamed", uuid, source, destination, sourceWindowId: holderId });
  }, [holderId, onFileMutated, uuid]);

  const handleFilesRemoved = useCallback((paths: string[]) => {
    const normalizedPaths = paths.map(normalizeRemotePath);
    const pathSet = new Set(normalizedPaths);
    const prefixes = normalizedPaths.map((path) => (path.endsWith("/") ? path : `${path}/`));
    const matchesRemoved = (targetPath: string) => {
      const normalizedPath = normalizeRemotePath(targetPath);
      return pathSet.has(normalizedPath) || prefixes.some((prefix) => normalizedPath.startsWith(prefix));
    };
    if (initialFile && matchesRemoved(initialFile.path)) {
      setInitialRevealDismissed(true);
    }
    emitFileMutation({ type: "removed", uuid, paths: normalizedPaths, sourceWindowId: holderId });
    onFileMutated?.({ type: "removed", uuid, paths: normalizedPaths, sourceWindowId: holderId });
  }, [holderId, initialFile, onFileMutated, uuid]);

  const shouldPromptUnsavedForPath = useCallback(
    (path: string) => {
      const doc = getSharedBuffer(uuid, path);
      if (!doc || doc.content === doc.savedContent) return false;
      // Only prompt when this is the LAST window holding the dirty buffer
      return getBufferHolderCount(uuid, path) <= 1;
    },
    [uuid],
  );

  const requestCloseDocument = useCallback((path: string) => {
    if (shouldPromptUnsavedForPath(path)) {
      setPendingClose({ kind: "tab", path });
      return;
    }
    closeDocumentNow(path);
  }, [closeDocumentNow, shouldPromptUnsavedForPath]);

  const requestCloseDocuments = useCallback(
    (paths: string[]) => {
      const targets = paths.filter((path) =>
        openPathsRef.current.includes(normalizeRemotePath(path)),
      );
      if (targets.length === 0) return;
      if (targets.some((path) => shouldPromptUnsavedForPath(path))) {
        setPendingClose({ kind: "tabs", paths: targets });
        return;
      }
      closeDocumentsNow(targets);
    },
    [closeDocumentsNow, shouldPromptUnsavedForPath],
  );

  const closeDialogNow = useCallback(() => {
    const paths = [...openPathsRef.current];
    openPathsRef.current = [];
    setOpenPaths([]);
    setActivePath(null);
    setPendingClose(null);
    setFullscreen(false);
    setTabContextPath(null);
    setTerminalOpen(false);
    setTerminalMounted(false);
    closeContextMenu();
    for (const path of paths) {
      releaseSharedBuffer(holderId, uuid, path);
    }
    openChangeRef.current(false);
  }, [closeContextMenu, holderId, uuid]);

  const requestCloseDialog = useCallback(() => {
    if (openPathsRef.current.some((path) => shouldPromptUnsavedForPath(path))) {
      setPendingClose({ kind: "dialog" });
      return;
    }
    closeDialogNow();
  }, [closeDialogNow, shouldPromptUnsavedForPath]);

  const onCloseRequestReadyRef = useRef(onCloseRequestReady);
  onCloseRequestReadyRef.current = onCloseRequestReady;
  useEffect(() => {
    onCloseRequestReadyRef.current?.(requestCloseDialog);
  }, [requestCloseDialog]);

  const confirmSaveAndClose = useCallback(async () => {
    if (!pendingClose) return;
    if (pendingClose.kind === "tab") {
      if (await saveDocument(pendingClose.path)) {
        closeDocumentNow(pendingClose.path);
        setPendingClose(null);
      }
      return;
    }
    if (pendingClose.kind === "tabs") {
      for (const path of pendingClose.paths) {
        if (!(await saveDocument(path))) return;
      }
      closeDocumentsNow(pendingClose.paths);
      setPendingClose(null);
      return;
    }
    if (await saveAll()) {
      closeDialogNow();
    }
  }, [closeDialogNow, closeDocumentNow, closeDocumentsNow, pendingClose, saveAll, saveDocument]);

  const confirmDiscardAndClose = useCallback(() => {
    if (!pendingClose) return;
    if (pendingClose.kind === "tab") {
      closeDocumentNow(pendingClose.path);
      setPendingClose(null);
      return;
    }
    if (pendingClose.kind === "tabs") {
      closeDocumentsNow(pendingClose.paths);
      setPendingClose(null);
      return;
    }
    closeDialogNow();
  }, [closeDialogNow, closeDocumentNow, closeDocumentsNow, pendingClose]);

  const downloadDocument = useCallback(
    (path: string) => {
      const editorDocument = documentsRef.current.find((item) => item.path === path);
      if (!editorDocument) return;
      const anchor = window.document.createElement("a");
      anchor.href = fileDownloadUrl(uuid, path);
      anchor.download = editorDocument.name;
      window.document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    },
    [uuid],
  );

  const closeModePaths = useCallback((path: string, mode: "current" | "others" | "left" | "right") => {
    const current = documentsRef.current;
    const index = current.findIndex((document) => document.path === path);
    if (index < 0) return [];
    if (mode === "current") return [path];
    if (mode === "others") {
      return current.filter((_, itemIndex) => itemIndex !== index).map((document) => document.path);
    }
    if (mode === "left") {
      return current.slice(0, index).map((document) => document.path);
    }
    return current.slice(index + 1).map((document) => document.path);
  }, []);

  const requestCloseMode = useCallback(
    (path: string, mode: "current" | "others" | "left" | "right") => {
      requestCloseDocuments(closeModePaths(path, mode));
    },
    [closeModePaths, requestCloseDocuments],
  );

  const handleDocumentDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setDocuments((current) => {
      const from = current.findIndex((document) => document.path === active.id);
      const to = current.findIndex((document) => document.path === over.id);
      if (from < 0 || to < 0) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }, [setDocuments]);

  const copyDocumentPath = useCallback(async (path: string) => {
    const copied = await copyTextToClipboard(formatClipboardPath(path));
    if (copied) {
      toast.success(t("file_manager.copy_path_success", "Path copied"));
    } else {
      toast.error(t("file_manager.copy_path_failed", "Could not copy path"));
    }
  }, [t]);

  const buildTabContextMenuItems = useCallback(
    (path: string | null): ContextMenuItemConfig[] => {
      if (!path) return [];
      const current = documentsRef.current;
      const document = current.find((item) => item.path === path);
      const index = current.findIndex((item) => item.path === path);
      if (!document || index < 0) return [];
      const dirty = document.content !== document.savedContent;
      return [
        {
          key: "save",
          label: t("file_manager.editor.save", "Save"),
          icon: <Save size={14} />,
          disabled: !isTextLikeDocumentKind(document.kind) || !dirty,
          onSelect: () => void saveDocument(path),
        },
        {
          key: "reveal-in-explorer",
          label: t("file_manager.editor.reveal_in_explorer", "Reveal in Explorer"),
          icon: <Crosshair size={14} />,
          onSelect: () => {
            setShowExplorer(true);
            setSidebarView("explorer");
            treeRef.current?.reveal(path);
          },
        },
        {
          key: "download",
          label: t("file_manager.download", "Download"),
          icon: <Download size={14} />,
          onSelect: () => downloadDocument(path),
        },
        {
          key: "copy-path",
          label: t("file_manager.copy_path", "Copy path"),
          icon: <Copy size={14} />,
          onSelect: () => void copyDocumentPath(path),
        },
        ...(onCreateShortcut
          ? [
              {
                key: "send-desktop-shortcut",
                label: t("terminal.desktop.shortcuts_action.send_to_desktop", "Send to desktop shortcut"),
                icon: <ArrowUpRight size={14} />,
                onSelect: () =>
                  onCreateShortcut({
                    kind: "file",
                    label: document.name || remoteBasename(path) || path,
                    serverUuid: uuid,
                    serverName,
                    serverOs,
                    path,
                  }),
              },
            ]
          : []),
        {
          key: "close-others",
          label: t("file_manager.editor.close_others", "Close Others"),
          separatorBefore: true,
          disabled: current.length <= 1,
          submenu: [
            {
              key: "close-others",
              label: t("file_manager.editor.close_others", "Close Others"),
              disabled: current.length <= 1,
              onSelect: () => requestCloseMode(path, "others"),
            },
            {
              key: "close-left",
              label: t("file_manager.editor.close_left", "Close Left"),
              disabled: index === 0,
              onSelect: () => requestCloseMode(path, "left"),
            },
            {
              key: "close-right",
              label: t("file_manager.editor.close_right", "Close Right"),
              disabled: index === current.length - 1,
              onSelect: () => requestCloseMode(path, "right"),
            },
            {
              key: "close-saved",
              label: t("file_manager.editor.close_saved", "Close Saved"),
              separatorBefore: true,
              disabled: !current.some((doc) => doc.content === doc.savedContent),
              onSelect: () =>
                requestCloseDocuments(
                  current
                    .filter((doc) => doc.content === doc.savedContent)
                    .map((doc) => doc.path),
                ),
            },
            {
              key: "close-all",
              label: t("file_manager.editor.close_all", "Close All"),
              onSelect: () =>
                requestCloseDocuments(current.map((doc) => doc.path)),
            },
          ],
        },
        {
          key: "close-current",
          label: t("file_manager.editor.close_tab", "Close Tab"),
          icon: <X size={14} />,
          destructive: true,
          onSelect: () => requestCloseDocument(path),
        },
      ];
    },
    [copyDocumentPath, downloadDocument, onCreateShortcut, requestCloseDocument, requestCloseDocuments, requestCloseMode, saveDocument, serverName, serverOs, t, uuid],
  );

  const switchDocument = useCallback((direction: number) => {
    const current = documentsRef.current;
    if (current.length < 2) return;
    const index = current.findIndex((document) => document.path === activePathRef.current);
    const next = (Math.max(index, 0) + direction + current.length) % current.length;
    setActivePath(current[next].path);
  }, []);

  const editorStateRef = useRef({ hasSelection: false, canUndo: false, canRedo: false });
  saveActiveRef.current = () => void saveActive();
  saveAllRef.current = () => void saveAll();

  const runEditorCommand = useCallback((commandId: string) => {
    editorRef.current?.triggerAction("context-menu", commandId, true);
    setTextContextMenu(null);
  }, []);

  const openQuickPath = useCallback(async (path: string, line = 1) => {
    const normalized = normalizeRemotePath(path.trim());
    if (!normalized || normalized === "/") return;
    try {
      const file = await fileService.stat(normalized);
      await openFile(file, line);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.load_failed", "Failed to load file"));
    }
  }, [fileService, openFile, t]);

  const jumpToLine = useCallback(
    (requestedLine: number, requestedColumn = 1) => {
      pendingRevealLineRef.current = requestedLine;
      editorRef.current?.revealLine(requestedLine, requestedColumn, true);
    },
    [],
  );

  const openPositionDialog = useCallback(() => {
    const current = cursorStore.getSnapshot();
    setPositionLine(String(current.line));
    setPositionColumn(String(current.column));
    setPositionOpen(true);
  }, [cursorStore]);

  const submitPosition = useCallback(() => {
    const requestedLine = Number.parseInt(positionLine, 10);
    const requestedColumn = Number.parseInt(positionColumn, 10);
    if (!Number.isFinite(requestedLine) || !Number.isFinite(requestedColumn)) return;
    jumpToLine(requestedLine, requestedColumn);
    setPositionOpen(false);
  }, [jumpToLine, positionColumn, positionLine]);

  const buildTextContextMenuItems = useCallback((): ContextMenuItemConfig[] => {
    const { hasSelection, canUndo, canRedo } = editorStateRef.current;
    return [
      {
        key: "cut",
        label: t("file_manager.editor.cut", "Cut"),
        icon: <Scissors size={14} />,
        disabled: !hasSelection,
        onSelect: () => runEditorCommand("editor.action.clipboardCutAction"),
      },
      {
        key: "copy",
        label: t("file_manager.editor.copy", "Copy"),
        icon: <Clipboard size={14} />,
        disabled: !hasSelection,
        onSelect: () => runEditorCommand("editor.action.clipboardCopyAction"),
      },
      {
        key: "paste",
        label: t("file_manager.editor.paste", "Paste"),
        icon: <SquareStack size={14} />,
        onSelect: () => runEditorCommand("editor.action.clipboardPasteAction"),
      },
      {
        key: "undo",
        label: t("file_manager.editor.undo", "Undo"),
        icon: <Undo2 size={14} />,
        disabled: !canUndo,
        separatorBefore: true,
        onSelect: () => runEditorCommand("undo"),
      },
      {
        key: "redo",
        label: t("file_manager.editor.redo", "Redo"),
        icon: <Redo2 size={14} />,
        disabled: !canRedo,
        onSelect: () => runEditorCommand("redo"),
      },
      {
        key: "select-all",
        label: t("file_manager.editor.select_all", "Select All"),
        icon: <FileText size={14} />,
        separatorBefore: true,
        onSelect: () => runEditorCommand("editor.action.selectAll"),
      },
    ];
  }, [runEditorCommand, t]);

  const openStatusMenu = useCallback((kind: StatusMenuKind, event: ReactMouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    openContextMenu({
      clientX: rect.left,
      clientY: rect.bottom + 2,
      preventDefault: () => {},
    });
    setStatusMenuKind(kind);
  }, [openContextMenu]);

  const setActiveLanguage = useCallback((language: string) => {
    const path = activePathRef.current;
    if (!path) return;
    setDocuments((current) =>
      current.map((document) => (document.path === path ? { ...document, language } : document)),
    );
    editorRef.current?.setLanguage(language);
  }, [setDocuments]);

  const openWithKind = useCallback(
    async (targetKind: FilePreviewKind) => {
      const path = activePathRef.current;
      if (!path) return;
      const doc = documentsRef.current.find((item) => item.path === path);
      if (!doc || doc.kind === targetKind) return;

      if (!isTextLikeDocumentKind(targetKind)) {
        openModeRequestTokenRef.current.set(
          path,
          (openModeRequestTokenRef.current.get(path) ?? 0) + 1,
        );
        setDocuments((current) =>
          current.map((item) =>
            item.path === path
              ? { ...item, kind: targetKind, loading: false, errorMessage: undefined }
              : item,
          ),
        );
        return;
      }

      if (doc.sourceBytes !== undefined) {
        openModeRequestTokenRef.current.set(
          path,
          (openModeRequestTokenRef.current.get(path) ?? 0) + 1,
        );
        setDocuments((current) =>
          current.map((item) =>
            item.path === path
              ? { ...item, kind: targetKind, loading: false, errorMessage: undefined }
              : item,
          ),
        );
        return;
      }

      if (doc.size > MAX_EDITABLE_FILE_SIZE) {
        setDocuments((current) =>
          current.map((item) =>
            item.path === path
              ? { ...item, kind: "too-large", loading: false, errorMessage: undefined }
              : item,
          ),
        );
        toast.error(
          t("file_manager.editor.too_large_preview", "File is too large to preview"),
        );
        return;
      }

      setDocuments((current) =>
        current.map((item) =>
          item.path === path
            ? {
                ...item,
                kind: targetKind,
                language: languageFromPath(item.path),
                loading: true,
                errorMessage: undefined,
              }
            : item,
        ),
      );
      await loadDocumentAsText(path, 1, targetKind);
    },
    [loadDocumentAsText, setDocuments, t],
  );

  const reopenDocumentWithEncoding = useCallback((path: string, encoding: RemoteTextEncoding) => {
    const document = documentsRef.current.find((item) => item.path === path);
    if (!document || !isTextLikeDocumentKind(document.kind) || !document.sourceBytes) return;
    try {
      const content = decodeRemoteTextBytes(document.sourceBytes, encoding);
      setDocuments((current) =>
        current.map((item) =>
          item.path === path
            ? { ...item, content, savedContent: content, encoding }
            : item,
        ),
      );
      if (activePathRef.current === path) {
        programmaticEditorValueRef.current = content;
        editorRef.current?.setValue(content);
        window.queueMicrotask(() => {
          if (programmaticEditorValueRef.current === content) {
            programmaticEditorValueRef.current = null;
          }
        });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("file_manager.editor.encoding_failed", "Unable to decode with this encoding"));
    }
  }, [setDocuments, t]);

  const requestReopenWithEncoding = useCallback((encoding: RemoteTextEncoding) => {
    const path = activePathRef.current;
    if (!path) return;
    const document = documentsRef.current.find((item) => item.path === path);
    if (!document || !isTextLikeDocumentKind(document.kind)) return;
    if (document.content !== document.savedContent) {
      setPendingEncodingReopen({ path, encoding });
      return;
    }
    reopenDocumentWithEncoding(path, encoding);
  }, [reopenDocumentWithEncoding]);

  const saveWithEncoding = useCallback(async (encoding: RemoteTextEncoding) => {
    const path = activePathRef.current;
    if (!path) return;
    await saveDocument(path, encoding);
  }, [saveDocument]);

  const confirmReopenWithEncoding = useCallback(() => {
    const pending = pendingEncodingReopen;
    if (!pending) return;
    setPendingEncodingReopen(null);
    reopenDocumentWithEncoding(pending.path, pending.encoding);
  }, [pendingEncodingReopen, reopenDocumentWithEncoding]);

  const buildStatusContextMenuItems = useCallback((): ContextMenuItemConfig[] => {
    if (statusMenuKind === "spaces") {
      return [2, 4, 8].map((size) => ({
        key: `spaces-${size}`,
        label: `${size} spaces`,
        icon: tabSize === size ? <Check size={14} /> : <span className="inline-block w-[14px]" />,
        onSelect: () => setTabSize(size),
      }));
    }
    if (statusMenuKind === "language") {
      return supportedLanguages.map((language) => ({
        key: language,
        label: language,
        icon: activeDocument?.language === language
          ? <Check size={14} />
          : <span className="inline-block w-[14px]" />,
        onSelect: () => setActiveLanguage(language),
      }));
    }
    if (statusMenuKind === "encoding") {
      const encodingChoices = (action: "reopen" | "save"): ContextMenuItemConfig[] =>
        REMOTE_TEXT_ENCODINGS.map((encoding) => ({
          key: `${action}-${encoding.value}`,
          label: encoding.label,
          icon: activeDocument?.encoding === encoding.value
            ? <Check size={14} />
            : <span className="inline-block w-[14px]" />,
          onSelect: () => {
            if (action === "reopen") {
              requestReopenWithEncoding(encoding.value);
            } else {
              void saveWithEncoding(encoding.value);
            }
          },
        }));
      const encodingDisabled = !activeDocument || !isTextLikeDocumentKind(activeDocument.kind);
      return [
        {
          key: "encoding-reopen",
          label: t("file_manager.editor.reopen_with_encoding", "Reopen with Encoding"),
          icon: <RotateCcw size={14} />,
          disabled: encodingDisabled,
          submenu: encodingChoices("reopen"),
        },
        {
          key: "encoding-save",
          label: t("file_manager.editor.save_with_encoding", "Save with Encoding"),
          icon: <Save size={14} />,
          disabled: encodingDisabled,
          separatorBefore: true,
          submenu: encodingChoices("save"),
        },
      ];
    }
    if (statusMenuKind === "openWith") {
      return OPEN_WITH_MODES.map((mode) => ({
        key: `open-with-${mode.kind}`,
        label: t(mode.i18nKey, mode.fallback),
        icon: activeDocument?.kind === mode.kind
          ? <Check size={14} />
          : <span className="inline-block w-[14px]" />,
        disabled: !activeDocument,
        onSelect: () => {
          void openWithKind(mode.kind);
        },
      }));
    }
    return [];
  }, [activeDocument, openWithKind, requestReopenWithEncoding, saveWithEncoding, statusMenuKind, setActiveLanguage, tabSize, t]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (
        hasAnyDirtySharedBuffer() ||
        documentsRef.current.some((document) => document.content !== document.savedContent)
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  useEffect(() => {
    if (!open || (windowMode && !isFocusedWindow)) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        windowMode &&
        rootRef.current &&
        event.target instanceof Node &&
        !rootRef.current.contains(event.target) &&
        event.target !== document.body &&
        event.target !== document.documentElement
      ) {
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && (event.key === "`" || event.code === "Backquote")) {
        event.preventDefault();
        event.stopPropagation();
        setTerminalOpen((value) => !value);
        return;
      }
      const inEditorTerminal =
        event.target instanceof HTMLElement &&
        Boolean(event.target.closest(".km-editor-terminal-panel"));
      if (inEditorTerminal) {
        return;
      }
      if (mod && !event.shiftKey && key === "s") {
        event.preventDefault();
        event.stopPropagation();
        saveActiveRef.current();
        return;
      }
      if (mod && event.shiftKey && key === "s") {
        event.preventDefault();
        event.stopPropagation();
        saveAllRef.current();
        return;
      }
      if (mod && !event.shiftKey && key === "p") {
        event.preventDefault();
        openQuickPalette("");
        return;
      }
      if (mod && !event.shiftKey && key === "g") {
        event.preventDefault();
        openQuickPalette(":");
        return;
      }
      if (mod && event.shiftKey && key === "o") {
        event.preventDefault();
        openQuickPalette("@");
        return;
      }
      if (mod && !event.shiftKey && key === "b") {
        event.preventDefault();
        setShowExplorer((value) => !value);
        return;
      }
      if (mod && event.shiftKey && key === "f") {
        event.preventDefault();
        setShowExplorer(true);
        setSidebarView("search");
        setSearchFocusTrigger((n) => n + 1);
        return;
      }
      if (mod && event.shiftKey && key === "e") {
        event.preventDefault();
        setShowExplorer(true);
        setSidebarView("explorer");
        return;
      }
      if (event.altKey && !mod && key === "w" && activePathRef.current) {
        event.preventDefault();
        requestCloseDocument(activePathRef.current);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isFocusedWindow, open, openQuickPalette, requestCloseDocument, windowMode]);


  const revealOutlineItem = useCallback((item: OutlineItem) => {
    editorRef.current?.revealLine(item.line, 1, true);
  }, []);

  const toggleOutlineNode = useCallback((key: string) => {
    setOutlineCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const triggerEditorAction = (action: "undo" | "redo") => {
    editorRef.current?.triggerAction("toolbar", action, true);
  };

  const getDockMaxWidth = useCallback((side: DockSide) => {
    const rowWidth = dockRowRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    const otherWidth =
      side === "left"
        ? Math.min(MAX_DOCK_WIDTH, outlineWidth)
        : Math.min(MAX_DOCK_WIDTH, explorerWidth);
    return Math.max(
      MIN_DOCK_WIDTH,
      Math.min(MAX_DOCK_WIDTH, rowWidth - otherWidth - MIN_EDITOR_WIDTH),
    );
  }, [explorerWidth, outlineWidth]);

  const handleDockResizeStart = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, side: DockSide) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      dockResizeRef.current = {
        side,
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: side === "left" ? explorerWidth : outlineWidth,
        maxWidth: getDockMaxWidth(side),
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [explorerWidth, getDockMaxWidth, outlineWidth],
  );

  const handleDockResizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const resizeState = dockResizeRef.current;
    if (!resizeState || resizeState.pointerId !== event.pointerId) return;
    const delta = event.clientX - resizeState.startX;
    const nextWidth = Math.round(
      Math.max(
        MIN_DOCK_WIDTH,
        Math.min(
          resizeState.maxWidth,
          resizeState.side === "left"
            ? resizeState.startWidth + delta
            : resizeState.startWidth - delta,
        ),
      ),
    );
    if (resizeState.side === "left") {
      setExplorerWidth(nextWidth);
    } else {
      setOutlineWidth(nextWidth);
    }
  };

  const handleDockResizeEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const resizeState = dockResizeRef.current;
    if (!resizeState || resizeState.pointerId !== event.pointerId) return;
    dockResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(resizeState.pointerId)) {
      event.currentTarget.releasePointerCapture(resizeState.pointerId);
    }
  };

  const mediaUrl = activeDocument
    ? fileDownloadUrl(uuid, activeDocument.path, true)
    : "";

  const openWithModeLabel = useCallback(
    (kind: DocumentKind) => {
      const matched = OPEN_WITH_MODES.find((item) => item.kind === kind);
      if (matched) {
        return t(matched.i18nKey, matched.fallback);
      }
      if (kind === "too-large") {
        return t("file_manager.editor.open_with_modes.too_large", "Too Large");
      }
      return t("file_manager.editor.open_with_modes.error", "Error");
    },
    [t],
  );

  const renderOutlineNode = (node: OutlineNode, depth: number): ReactNode => {
    const expanded = !outlineCollapsed.has(node.key);
    return (
      <div key={node.key} style={{ paddingLeft: `${depth * 10}px` }}>
        <div className="flex min-w-0 items-center">
          <button
            type="button"
            className={`mr-0.5 inline-flex h-6 w-4 shrink-0 items-center justify-center border-0 bg-transparent ${
              node.children.length > 0 ? "text-[#969696] hover:text-white" : "opacity-0 pointer-events-none"
            }`}
            onClick={() => toggleOutlineNode(node.key)}
            disabled={node.children.length === 0}
            aria-expanded={node.children.length > 0 ? expanded : undefined}
          >
            {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </button>
          <button
            type="button"
            className="min-w-0 flex-1 truncate rounded-[4px] border-0 bg-transparent pr-2 py-1 text-left text-xs text-[#d4d4d4] hover:bg-white/[0.08]"
            onClick={() => revealOutlineItem(node.item)}
            title={`${node.item.label} - ${node.item.detail}`}
          >
            {node.item.label}
          </button>
          <span className="pr-2 text-[10px] text-neutral-400">{node.item.line}</span>
        </div>
        {expanded &&
          node.children.map((child) => renderOutlineNode(child, depth + 1))}
      </div>
    );
  };

  useEffect(() => {
    if (!open || activeDocument?.kind !== "office") {
      setOfficePreviewSrc(null);
      setOfficePreviewError(null);
      return;
    }
    let cancelled = false;
    setOfficePreviewSrc(null);
    setOfficePreviewError(null);
    void fetchOfficePreviewUrl(uuid, activeDocument.path)
      .then((url) => {
        if (!cancelled) setOfficePreviewSrc(url);
      })
      .catch((error) => {
        if (!cancelled) {
          setOfficePreviewSrc(null);
          setOfficePreviewError(error instanceof Error ? error.message : "Failed to create Office preview");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeDocument?.kind, activeDocument?.path, open, uuid]);

  if (!open) {
    return null;
  }

  const isCompactExplorer = containerWidth < 680;
  const canShowOutline = containerWidth >= 820;

  const editorInner = (
    <div
      ref={rootRef}
      className={
        windowMode
          ? `km-file-editor relative flex h-full min-h-0 w-full flex-col overflow-hidden text-[#cccccc] ${
              hasBackground ? "km-file-editor-has-bg bg-transparent" : "bg-[#181818]"
            }`
          : `km-file-editor ${hasBackground ? "km-file-editor-has-bg !bg-[#000000]" : "!bg-[#181818]"} !fixed !m-0 !max-w-none overflow-hidden !rounded-[6px] !border !border-[#555] !p-0 !shadow-2xl`
      }
      style={
        windowMode
          ? { fontFamily }
          : fullscreen
            ? {
                inset: 0,
                width: "100vw",
                height: "100vh",
                maxWidth: "none",
                maxHeight: "none",
                transform: "none",
                fontFamily,
              }
            : {
                inset: "3vh 2vw",
                width: "96vw",
                height: "94vh",
                maxWidth: "none",
                maxHeight: "none",
                transform: "none",
                fontFamily,
              }
      }
      role={windowMode ? undefined : "dialog"}
      aria-modal={windowMode ? undefined : "false"}
      aria-label={activeDocument?.path ?? t("file_manager.editor.title", "File editor")}
    >
      {!windowMode && hasBackground && (
        <TerminalBackgroundMedia
          url={backgroundUrl}
          offsetX={resolvedSettings.backgroundOffsetX}
          offsetY={resolvedSettings.backgroundOffsetY}
          scale={resolvedSettings.backgroundScale}
          opacity={resolvedSettings.backgroundOpacity}
          blur={resolvedSettings.backgroundBlur}
        />
      )}
      <div className="sr-only">
          {t("file_manager.editor.title", "File editor")}
      </div>
      <div className="sr-only">
          {activeDocument?.path ?? t("file_manager.editor.title", "File editor")}
      </div>

        <div
          className={`relative z-[1] flex h-full min-h-0 flex-col text-[#cccccc] ${
            hasBackground ? "bg-transparent" : "bg-[#181818]"
          }`}
        >
          {!windowMode && (
            <div
              className={`flex h-9 shrink-0 items-center pl-3 ${
                hasBackground
                  ? "border-b border-white/[0.08] bg-[#161616]/40 backdrop-blur-[12px]"
                  : "border-b border-[#2b2b2b] bg-[#202020]"
              }`}
            >
              <Code2 size={16} className="mr-2 text-[#55a7e0]" />
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-[#eeeeee]">
                {activeDocument?.path ?? t("file_manager.editor.title", "File editor")}
                {activeDocument && activeDocument.content !== activeDocument.savedContent ? " *" : ""}
              </span>
              <button
                type="button"
                className={editorIconButton}
                onClick={() => setFullscreen((value) => !value)}
                title={fullscreen ? t("file_manager.editor.restore", "Restore") : t("file_manager.editor.maximize", "Maximize")}
              >
                {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
              <button
                type="button"
                className={`${editorIconButton} hover:bg-[#c42b1c]`}
                onClick={requestCloseDialog}
                title={t("common.close", "Close")}
              >
                <X size={16} />
              </button>
            </div>
          )}

          <div
            className={`flex h-8 shrink-0 items-center gap-0.5 px-1 ${
              hasBackground
                ? "border-b border-white/[0.08] bg-[#141414]/35 backdrop-blur-[12px]"
                : "border-b border-[#2b2b2b] bg-[#181818]"
            }`}
          >
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <button className="h-7 px-2 text-xs text-[#cccccc] hover:bg-[#333333]">
                  {t("file_manager.editor.menu.file", "File")}
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content size="1" color="gray" highContrast>
                <DropdownMenu.Item onSelect={() => void saveActive()} shortcut="Ctrl+S">
                  <Save size={14} /> {t("file_manager.editor.save", "Save")}
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={() => void saveAll()} shortcut="Ctrl+Shift+S">
                  <SaveAll size={14} /> {t("file_manager.editor.save_all", "Save All")}
                </DropdownMenu.Item>
                <DropdownMenu.Separator />
                <DropdownMenu.Item onSelect={() => activePath && requestCloseDocument(activePath)} shortcut="Alt+W">
                  {t("file_manager.editor.close_file", "Close File")}
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={() => openQuickPalette("")} shortcut="Ctrl+P">
                  {t("file_manager.editor.go_to", "Go to File")}
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={() => openQuickPalette(":")} shortcut="Ctrl+G">
                  {t("file_manager.editor.go_to_position", "Go to Line/Column")}
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() => {
                    setShowExplorer(true);
                    setSidebarView("search");
                    setSearchFocusTrigger((n) => n + 1);
                  }}
                  shortcut="Ctrl+Shift+F"
                >
                  {t("file_manager.editor.search_in_files", "Search in Files")}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <button className="h-7 px-2 text-xs text-[#cccccc] hover:bg-[#333333]">
                  {t("file_manager.editor.menu.edit", "Edit")}
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content size="1" color="gray" highContrast>
                <DropdownMenu.Item onSelect={() => triggerEditorAction("undo")} shortcut="Ctrl+Z">
                  <Undo2 size={14} /> {t("file_manager.editor.undo", "Undo")}
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={() => triggerEditorAction("redo")} shortcut="Ctrl+Y">
                  <Redo2 size={14} /> {t("file_manager.editor.redo", "Redo")}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <button className="h-7 px-2 text-xs text-[#cccccc] hover:bg-[#333333]">
                  {t("file_manager.editor.menu.view", "View")}
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content size="1" color="gray" highContrast>
                <DropdownMenu.CheckboxItem checked={showExplorer} onCheckedChange={setShowExplorer}>
                  {t("file_manager.editor.explorer", "Explorer")}
                </DropdownMenu.CheckboxItem>
                <DropdownMenu.CheckboxItem checked={showOutline} onCheckedChange={setShowOutline}>
                  {t("file_manager.editor.outline", "Outline")}
                </DropdownMenu.CheckboxItem>
                <DropdownMenu.CheckboxItem checked={showMinimap} onCheckedChange={setShowMinimap}>
                  {t("file_manager.editor.minimap", "Minimap")}
                </DropdownMenu.CheckboxItem>
                <DropdownMenu.CheckboxItem
                  checked={terminalOpen}
                  onCheckedChange={(checked) => setTerminalOpen(checked === true)}
                >
                  {t("terminal.title", "Terminal")}
                </DropdownMenu.CheckboxItem>
                <DropdownMenu.CheckboxItem checked={wordWrap} onCheckedChange={setWordWrap}>
                  {t("file_manager.editor.word_wrap", "Word Wrap")}
                </DropdownMenu.CheckboxItem>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
            <div className="mx-1 h-4 w-px bg-[#3a3a3a]" />
            <button
              className={editorIconButton}
              disabled={
                !activeDocument ||
                !isTextLikeDocumentKind(activeDocument.kind) ||
                activeDocument.content === activeDocument.savedContent ||
                savingPaths.has(activeDocument.path)
              }
              onClick={() => void saveActive()}
              title={t("file_manager.editor.save", "Save")}
            >
              <Save size={15} />
            </button>
            <button className={editorIconButton} onClick={() => triggerEditorAction("undo")} title={t("file_manager.editor.undo", "Undo")}>
              <Undo2 size={15} />
            </button>
            <button className={editorIconButton} onClick={() => triggerEditorAction("redo")} title={t("file_manager.editor.redo", "Redo")}>
              <Redo2 size={15} />
            </button>
            <button
              type="button"
              onClick={() => openQuickPalette("")}
              title={`${t("file_manager.editor.go_to", "Go to File")} (Ctrl+P)`}
              className="ml-2 hidden h-6 w-56 items-center gap-1.5 rounded-[4px] border border-white/[0.1] bg-black/25 px-2 text-[11px] text-neutral-400 transition-colors hover:border-white/[0.2] hover:text-neutral-200 sm:inline-flex"
            >
              <Search size={12} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate text-left">
                {serverName || t("file_manager.editor.go_to", "Go to File")}
              </span>
              <kbd className="rounded bg-white/[0.08] px-1 py-0.2 font-mono text-[10px] text-neutral-400">
                Ctrl+P
              </kbd>
            </button>
            <div className="ml-auto flex items-center gap-0.5">
              <button
                type="button"
                className={`${editorIconButton} ${terminalOpen ? "!text-[#55a7e0]" : ""}`}
                onClick={() => setTerminalOpen((value) => !value)}
                title={`${t("terminal.title", "Terminal")} (Ctrl+\`)`}
              >
                <SquareTerminal size={15} />
              </button>
              <button className={editorIconButton} onClick={() => setShowExplorer((value) => !value)} title={`${t("file_manager.editor.explorer", "Explorer")} (Ctrl+B)`}>
                {showExplorer ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
              </button>
              <button className={editorIconButton} onClick={() => setShowOutline((value) => !value)} title={t("file_manager.editor.outline", "Outline")}>
                {showOutline ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
              </button>
            </div>
          </div>

          <div ref={dockRowRef} className="relative flex min-h-0 flex-1">
            {/* VS Code 风格左侧 Activity Bar */}
            <nav
              aria-label={t("file_manager.editor.activity_bar", "Workbench views")}
              className={`flex w-10 shrink-0 flex-col items-center py-1.5 ${
                hasBackground
                  ? "border-r border-white/[0.08] bg-[#101010]/60 backdrop-blur-[10px]"
                  : "border-r border-[#2b2b2b] bg-[#161616]"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  if (showExplorer && sidebarView === "explorer") {
                    setShowExplorer(false);
                  } else {
                    setShowExplorer(true);
                    setSidebarView("explorer");
                  }
                }}
                title={`${t("file_manager.editor.explorer", "Explorer")} (Ctrl+Shift+E)`}
                className={`relative mb-1 flex h-9 w-10 items-center justify-center border-0 bg-transparent transition-colors ${
                  showExplorer && sidebarView === "explorer"
                    ? "text-white"
                    : "text-neutral-500 hover:text-neutral-200"
                }`}
              >
                {showExplorer && sidebarView === "explorer" && (
                  <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-r bg-[#55a7e0]" />
                )}
                <Files size={18} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (showExplorer && sidebarView === "search") {
                    setShowExplorer(false);
                  } else {
                    setShowExplorer(true);
                    setSidebarView("search");
                    setSearchFocusTrigger((n) => n + 1);
                  }
                }}
                title={`${t("file_manager.editor.search_in_files", "Search in Files")} (Ctrl+Shift+F)`}
                className={`relative mb-1 flex h-9 w-10 items-center justify-center border-0 bg-transparent transition-colors ${
                  showExplorer && sidebarView === "search"
                    ? "text-white"
                    : "text-neutral-500 hover:text-neutral-200"
                }`}
              >
                {showExplorer && sidebarView === "search" && (
                  <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-r bg-[#55a7e0]" />
                )}
                <Search size={18} strokeWidth={1.75} />
              </button>
              <div className="mt-auto flex flex-col items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTerminalOpen((value) => !value)}
                  title={`${t("terminal.title", "Terminal")} (Ctrl+\`)`}
                  className={`relative flex h-9 w-10 items-center justify-center border-0 bg-transparent transition-colors ${
                    terminalOpen ? "text-[#55a7e0]" : "text-neutral-500 hover:text-neutral-200"
                  }`}
                >
                  <SquareTerminal size={17} strokeWidth={1.75} />
                  {terminalOpen && (
                    <span className="absolute bottom-1.5 right-2 h-1.5 w-1.5 rounded-full bg-[#55a7e0]" />
                  )}
                </button>
              </div>
            </nav>

            {showExplorer && (
              <aside
                className={`flex shrink-0 flex-col ${
                  isCompactExplorer
                    ? "absolute inset-y-0 left-10 z-20 shadow-2xl"
                    : "relative z-auto shadow-none"
                } ${
                  hasBackground
                    ? isCompactExplorer
                      ? "border-r border-white/[0.08] bg-[#121212]/90 backdrop-blur-[10px]"
                      : "border-r border-white/[0.08] bg-[#121212]/55 backdrop-blur-[6px]"
                    : "border-r border-[#2b2b2b] bg-[#181818]"
                }`}
                style={{ width: isCompactExplorer ? Math.min(explorerWidth, Math.max(200, containerWidth - 52)) : explorerWidth }}
              >
                {sidebarView === "explorer" ? (
                  <>
                    <div className="flex h-8 shrink-0 items-center justify-between gap-1 border-b border-white/[0.06] pl-2.5 pr-1">
                      <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-[#bbbbbb]">
                        {t("file_manager.editor.explorer", "Explorer")}
                      </span>
                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          onClick={() => treeRef.current?.createFile()}
                          title={t("file_manager.new_file", "New File")}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-white"
                        >
                          <FilePlus2 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => treeRef.current?.createFolder()}
                          title={t("file_manager.new_folder", "New Folder")}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-white"
                        >
                          <FolderPlus size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTreeFilterOpen((prev) => {
                              if (prev) setTreeFilter("");
                              return !prev;
                            });
                          }}
                          title={t("file_manager.editor.filter_tree", "Filter loaded files")}
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-[3px] border-0 bg-transparent hover:bg-white/[0.1] ${
                            treeFilterOpen || treeFilter ? "text-[#55a7e0]" : "text-neutral-400 hover:text-white"
                          }`}
                        >
                          <Filter size={13} />
                        </button>
                        <DropdownMenu.Root>
                          <DropdownMenu.Trigger>
                            <button
                              type="button"
                              title={t("file_manager.sort", "Sort")}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-white"
                            >
                              <ArrowUpDown size={13} />
                            </button>
                          </DropdownMenu.Trigger>
                          <DropdownMenu.Content size="1" color="gray" highContrast>
                            {(["name", "modified", "size"] as FileSortField[]).map((field) => (
                              <DropdownMenu.Item
                                key={field}
                                onSelect={() =>
                                  setTreeSort((prev) =>
                                    prev.field === field
                                      ? { field, direction: prev.direction === "asc" ? "desc" : "asc" }
                                      : { field, direction: field === "name" ? "asc" : "desc" },
                                  )
                                }
                              >
                                <span className="inline-flex w-3.5 items-center justify-center">
                                  {treeSort.field === field ? <Check size={12} /> : null}
                                </span>
                                {field === "name"
                                  ? t("file_manager.sort_name", "Name")
                                  : field === "modified"
                                    ? t("file_manager.sort_modified", "Modified")
                                    : t("file_manager.sort_size", "Size")}
                                {treeSort.field === field && (
                                  <span className="ml-auto pl-2 text-[10px] opacity-65">
                                    {treeSort.direction === "asc" ? "↑" : "↓"}
                                  </span>
                                )}
                              </DropdownMenu.Item>
                            ))}
                            <DropdownMenu.Separator />
                            <DropdownMenu.CheckboxItem
                              checked={showHiddenFiles}
                              onCheckedChange={(checked) => setShowHiddenFiles(checked === true)}
                            >
                              {t("file_manager.show_hidden", "Show hidden files")}
                            </DropdownMenu.CheckboxItem>
                          </DropdownMenu.Content>
                        </DropdownMenu.Root>
                        <button
                          type="button"
                          onClick={() => setShowHiddenFiles((v) => !v)}
                          title={
                            showHiddenFiles
                              ? t("file_manager.hide_hidden", "Hide hidden files")
                              : t("file_manager.show_hidden", "Show hidden files")
                          }
                          className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-white"
                        >
                          {showHiddenFiles ? <Eye size={13} /> : <EyeOff size={13} />}
                        </button>
                        {activePath && (
                          <button
                            type="button"
                            onClick={() => treeRef.current?.reveal(activePath)}
                            title={t("file_manager.editor.reveal_in_explorer", "Reveal Active File")}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-white"
                          >
                            <Crosshair size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => treeRef.current?.collapseAll()}
                          title={t("file_manager.editor.collapse_all", "Collapse Folders")}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-white"
                        >
                          <ChevronsDownUp size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => treeRef.current?.refreshAll()}
                          title={t("common.refresh", "Refresh")}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.1] hover:text-white"
                        >
                          <RefreshCw size={12} />
                        </button>
                      </div>
                    </div>

                    {/* Root directory switcher bar */}
                    <div className="flex h-7 shrink-0 items-center gap-1 border-b border-white/[0.06] bg-black/20 px-2 text-[11px]">
                      <FolderOpen size={12} className="shrink-0 text-[#e5b567]" />
                      {rootEditing ? (
                        <input
                          autoFocus
                          data-editor-root-input="true"
                          value={rootDraft}
                          onChange={(e) => setRootDraft(e.target.value)}
                          onBlur={() => commitRootDir(rootDraft)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitRootDir(rootDraft);
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              setRootDraft(editorRootDir);
                              setRootEditing(false);
                            }
                          }}
                          className="h-5 min-w-0 flex-1 rounded border border-[#55a7e0]/60 bg-black/45 px-1.5 font-mono text-[11px] text-white outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          data-editor-root-button="true"
                          onClick={() => {
                            setRootDraft(editorRootDir);
                            setRootEditing(true);
                          }}
                          title={t("file_manager.editor.change_root", "Click to change root directory")}
                          className="min-w-0 flex-1 cursor-pointer truncate rounded border-0 bg-transparent px-1 py-0.5 text-left font-mono text-[11px] text-neutral-300 hover:bg-white/[0.08] hover:text-white"
                        >
                          {editorRootDir}
                        </button>
                      )}
                      {editorRootDir !== "/" && !rootEditing && (
                        <button
                          type="button"
                          onClick={() => commitRootDir("/")}
                          title={t("file_manager.editor.reset_root", "Reset root to /")}
                          className="inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-500 hover:bg-white/[0.1] hover:text-white"
                        >
                          <X size={10} />
                        </button>
                      )}
                    </div>

                    {treeFilterOpen && (
                      <div className="flex shrink-0 items-center gap-1 border-b border-white/[0.06] px-2 py-1.5">
                        <Filter size={12} className="shrink-0 text-neutral-500" />
                        <input
                          autoFocus
                          value={treeFilter}
                          onChange={(event) => setTreeFilter(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              setTreeFilter("");
                              setTreeFilterOpen(false);
                            }
                          }}
                          placeholder={t("file_manager.editor.filter_tree_placeholder", "Filter loaded files...")}
                          className="h-5 min-w-0 flex-1 border-0 bg-transparent text-xs text-neutral-100 placeholder-neutral-500 outline-none"
                        />
                        {treeFilter && (
                          <button
                            type="button"
                            onClick={() => setTreeFilter("")}
                            className="inline-flex h-4 w-4 items-center justify-center border-0 bg-transparent text-neutral-400 hover:text-white"
                          >
                            <X size={11} />
                          </button>
                        )}
                      </div>
                    )}

                    {/* VS Code 风格 Open Editors 折叠分组 */}
                    {documents.length > 0 && (
                      <div className="shrink-0 border-b border-white/[0.08]">
                        <button
                          type="button"
                          onClick={() => setShowOpenEditors((v) => !v)}
                          className="flex h-6 w-full items-center gap-1 border-0 bg-white/[0.03] px-2 text-left text-[10px] font-semibold uppercase tracking-wide text-[#bbbbbb] hover:bg-white/[0.06]"
                        >
                          {showOpenEditors ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          <span className="flex-1 truncate">
                            {t("file_manager.editor.open_editors", "Open Editors")}
                          </span>
                          <span className="rounded bg-white/[0.08] px-1 text-[10px] tabular-nums text-neutral-400">
                            {documents.length}
                          </span>
                        </button>
                        {showOpenEditors && (
                          <div className="max-h-36 overflow-y-auto py-0.5">
                            {documents.map((doc) => {
                              const isDirty = doc.content !== doc.savedContent;
                              const isCurrent = doc.path === activePath;
                              return (
                                <div
                                  key={doc.path}
                                  onClick={() => setActivePath(doc.path)}
                                  title={doc.path}
                                  className={`group flex h-6 cursor-pointer items-center gap-1.5 px-2 text-xs transition-colors ${
                                    isCurrent
                                      ? "bg-white/[0.14] text-white"
                                      : "text-[#cccccc] hover:bg-white/[0.07]"
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      requestCloseDocument(doc.path);
                                    }}
                                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border-0 bg-transparent text-neutral-400 hover:bg-white/[0.12] hover:text-white"
                                    title={t("file_manager.editor.close_file", "Close File")}
                                  >
                                    {isDirty ? (
                                      <>
                                        <span className="h-1.5 w-1.5 rounded-full bg-[#e5c07b] group-hover:hidden" />
                                        <X size={11} className="hidden group-hover:block" />
                                      </>
                                    ) : (
                                      <X size={11} className="opacity-0 group-hover:opacity-100" />
                                    )}
                                  </button>
                                  <FileTypeIcon name={doc.name} size={13} />
                                  <span className={`min-w-0 flex-1 truncate ${isDirty ? "text-[#e5c07b]" : ""}`}>
                                    {doc.name}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex h-8 shrink-0 items-center justify-between border-b border-white/[0.06] px-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#bbbbbb]">
                    <span>{t("file_manager.editor.search_in_files", "Search")}</span>
                  </div>
                )}

                {/* RemoteFileTree 常驻挂载，切换搜索面板不丢已展开目录缓存 */}
                <div className={sidebarView === "explorer" ? "min-h-0 flex-1" : "hidden"}>
                  <RemoteFileTree
                    key={`${uuid}:${editorRootDir}`}
                    ref={treeRef}
                    uuid={uuid}
                    rootPath={editorRootDir}
                    activePath={activePath ?? undefined}
                    refreshToken={refreshToken}
                    revealPath={
                      activePath ??
                      (initialRevealDismissed
                        ? null
                        : initialFile?.path ?? activeDirectory ?? null)
                    }
                    showHidden={showHiddenFiles}
                    sortConfig={treeSort}
                    filterQuery={treeFilter}
                    onOpenFile={(file) => void openFile(file)}
                    onFileCreated={(file) => void openFile(file)}
                    onFilesRemoved={handleFilesRemoved}
                    onFileRenamed={handleFileRenamed}
                    onChanged={onChanged}
                  />
                </div>
                {sidebarView === "search" && (
                  <div className="min-h-0 flex-1">
                    <WorkbenchSearchPanel
                      uuid={uuid}
                      fileService={fileService}
                      defaultScopePath={
                        activeDocument
                          ? remoteDirname(activeDocument.path)
                          : editorRootDir
                      }
                      focusTrigger={searchFocusTrigger}
                      onOpenMatch={(path, line) => void openQuickPath(path, line)}
                    />
                  </div>
                )}
              </aside>
            )}

            {showExplorer && !isCompactExplorer && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t("file_manager.editor.explorer", "Explorer")}
                className={`h-full w-1 shrink-0 cursor-col-resize transition-colors hover:bg-[#55a7e0] focus-visible:bg-[#55a7e0] focus-visible:outline-none ${
                  hasBackground ? "bg-white/[0.08]" : "bg-[#2b2b2b]"
                }`}
                onPointerDown={(event) => handleDockResizeStart(event, "left")}
                onPointerMove={handleDockResizeMove}
                onPointerUp={handleDockResizeEnd}
                onPointerCancel={handleDockResizeEnd}
              />
            )}

            <main
              className={`flex min-w-0 flex-1 flex-col ${
                hasBackground ? "bg-transparent" : "bg-[#1e1e1e]"
              }`}
            >
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                modifiers={[restrictToHorizontalAxis]}
                onDragEnd={handleDocumentDragEnd}
              >
                <SortableContext
                  items={documents.map((document) => document.path)}
                  strategy={horizontalListSortingStrategy}
                >
                  <div
                    ref={tabStripRef}
                    className={`flex h-9 shrink-0 overflow-x-auto overflow-y-hidden ${
                      hasBackground
                        ? "border-b border-white/[0.08] bg-[#121212]/32 backdrop-blur-[12px]"
                        : "border-b border-[#2b2b2b] bg-[#181818]"
                    }`}
                    onWheel={(event) => {
                      if (!event.deltaY) return;
                      event.preventDefault();
                      tabStripRef.current?.scrollBy({ left: event.deltaY });
                    }}
                  >
                    {documents.map((document) => (
                      <EditorTabItem
                        key={document.path}
                        document={document}
                        active={document.path === activePath}
                        hasBackground={hasBackground}
                        onActivate={setActivePath}
                        onRequestClose={requestCloseDocument}
                        onContextMenu={(event, path) => {
                          setTabContextPath(path);
                          openContextMenu(event);
                        }}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>

              {/* VS Code 风格路径面包屑栏：点击目录可弹出同级文件快速切换 */}
              {activeDocument && (
                <div
                  className={`flex h-7 shrink-0 items-center px-2.5 ${
                    hasBackground
                      ? "border-b border-white/[0.06] bg-[#141414]/25 backdrop-blur-[6px]"
                      : "border-b border-[#262626] bg-[#1e1e1e]"
                  }`}
                >
                  <PathBreadcrumbs
                    mode="editor"
                    path={activeDocument.path}
                    listDirectory={fileService.list}
                    onSelectFile={(file) => void openFile(file)}
                  />
                  {(activeDocument.language === "html" ||
                    /\.(?:html?|xhtml)$/i.test(activeDocument.name) ||
                    activeDocument.kind === "html") && (
                    <div className="ml-2 flex shrink-0 items-center gap-1">
                      {activeDocument.kind === "html" && (
                        <button
                          type="button"
                          onClick={() => setHtmlPreviewNonce((n) => n + 1)}
                          title={t("common.refresh", "Refresh")}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-[3px] border-0 bg-transparent text-neutral-400 transition-colors hover:bg-white/[0.1] hover:text-white"
                        >
                          <RefreshCw size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void openWithKind(activeDocument.kind === "html" ? "text" : "html")
                        }
                        className={`inline-flex h-5 items-center gap-1 rounded-[3px] border px-1.5 text-[11px] transition-colors ${
                          activeDocument.kind === "html"
                            ? "border-[#55a7e0]/50 bg-[#007acc]/25 text-[#8cc8f5] hover:bg-[#007acc]/35"
                            : "border-white/[0.1] bg-white/[0.04] text-neutral-300 hover:bg-white/[0.1] hover:text-white"
                        }`}
                        title={
                          activeDocument.kind === "html"
                            ? t("file_manager.editor.back_to_code", "Edit Code")
                            : t("file_manager.editor.open_with_modes.html", "HTML Preview")
                        }
                      >
                        {activeDocument.kind === "html" ? (
                          <>
                            <Code2 size={12} />
                            <span>{t("file_manager.editor.back_to_code", "Edit Code")}</span>
                          </>
                        ) : (
                          <>
                            <Eye size={12} />
                            <span>{t("file_manager.editor.preview", "Preview")}</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                  {(activeDocument.language === "markdown" ||
                    /\.(?:md|markdown|mdown|mkdn|mkd)$/i.test(activeDocument.name) ||
                    activeDocument.kind === "markdown") && (
                    <div className="ml-2 flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          void openWithKind(
                            activeDocument.kind === "markdown" ? "text" : "markdown",
                          )
                        }
                        className={`inline-flex h-5 items-center gap-1 rounded-[3px] border px-1.5 text-[11px] transition-colors ${
                          activeDocument.kind === "markdown"
                            ? "border-[#55a7e0]/50 bg-[#007acc]/25 text-[#8cc8f5] hover:bg-[#007acc]/35"
                            : "border-white/[0.1] bg-white/[0.04] text-neutral-300 hover:bg-white/[0.1] hover:text-white"
                        }`}
                        title={
                          activeDocument.kind === "markdown"
                            ? t("file_manager.editor.back_to_code", "Edit Code")
                            : t("file_manager.editor.open_with_modes.markdown", "Markdown Preview")
                        }
                      >
                        {activeDocument.kind === "markdown" ? (
                          <>
                            <Code2 size={12} />
                            <span>{t("file_manager.editor.back_to_code", "Edit Code")}</span>
                          </>
                        ) : (
                          <>
                            <Eye size={12} />
                            <span>{t("file_manager.editor.preview", "Preview")}</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}

        <FileContextMenu
                open={contextMenuOpen}
                position={contextMenuPosition}
                items={buildTabContextMenuItems(tabContextPath)}
                onOpenChange={(open) => {
                  if (!open) {
                    closeContextMenu();
                    setTabContextPath(null);
                  }
                }}
              />

              <FileContextMenu
                open={textContextMenu !== null}
                position={textContextMenu}
                items={buildTextContextMenuItems()}
                onOpenChange={(open) => {
                  if (!open) setTextContextMenu(null);
                }}
              />

              <FileContextMenu
                open={statusMenuKind !== null}
                position={contextMenuOpen ? contextMenuPosition : null}
                items={buildStatusContextMenuItems()}
                onOpenChange={(open) => {
                  if (!open) {
                    closeContextMenu();
                    setStatusMenuKind(null);
                  }
                }}
              />

              <WorkbenchQuickOpen
                open={quickOpenOpen}
                initialQuery={quickOpenInitialQuery}
                fileService={fileService}
                openDocuments={documents.map((doc) => ({
                  path: doc.path,
                  name: doc.name,
                  dirty: doc.content !== doc.savedContent,
                }))}
                recentPaths={recentFiles}
                loadedFiles={quickOpenOpen ? treeRef.current?.getLoadedFiles() ?? [] : []}
                symbols={outline}
                activePath={activePath}
                onOpenPath={(path) => void openQuickPath(path)}
                onGoToLine={jumpToLine}
                onClose={() => setQuickOpenOpen(false)}
              />

              <TerminalDialog
                open={positionOpen}
                title={t("file_manager.editor.go_to_position", "Go to Line/Column")}
                fields={[
                  {
                    key: "line",
                    label: t("file_manager.editor.line", "Line"),
                    value: positionLine,
                    onChange: setPositionLine,
                  },
                  {
                    key: "column",
                    label: t("file_manager.editor.column", "Column"),
                    value: positionColumn,
                    onChange: setPositionColumn,
                  },
                ]}
                confirmLabel={t("common.confirm", "Confirm")}
                onSubmit={submitPosition}
                onCancel={() => setPositionOpen(false)}
              />

              <div className="relative min-h-0 flex-1">
                {activeDocument?.loading && (
                  <>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] overflow-hidden bg-[#55a7e0]/20"
                    >
                      <div className="h-full w-1/3 animate-pulse bg-[#55a7e0]" />
                    </div>
                    <div
                      role="status"
                      className="pointer-events-none absolute right-3 top-2 z-10 inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] bg-[#161616]/90 px-2.5 py-1 text-[11px] text-neutral-300 shadow-lg backdrop-blur-sm"
                    >
                      <Loader2 size={12} className="animate-spin text-[#55a7e0]" />
                      <span>{t("loading", "Loading...")}</span>
                    </div>
                  </>
                )}
                {!activeDocument && (
                  <div className="flex h-full flex-col items-center justify-center gap-6 px-6 text-neutral-400">
                    <div className="flex flex-col items-center gap-2 text-center">
                      <Code2 size={46} strokeWidth={1.1} className="text-[#55a7e0]/80" />
                      <span className="text-sm font-medium text-neutral-200">
                        {serverName || t("file_manager.editor.title", "File editor")}
                      </span>
                      <span className="text-xs text-neutral-500">
                        {t("file_manager.editor.empty", "Open a file from Explorer")}
                      </span>
                    </div>

                    <div className="grid w-full max-w-sm grid-cols-1 gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => openQuickPalette("")}
                        className="flex items-center justify-between rounded-[6px] border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-left text-neutral-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-white"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Search size={14} className="text-[#55a7e0]" />
                          {t("file_manager.editor.go_to", "Go to File")}
                        </span>
                        <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-neutral-400">
                          Ctrl+P
                        </kbd>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowExplorer(true);
                          setSidebarView("search");
                          setSearchFocusTrigger((n) => n + 1);
                        }}
                        className="flex items-center justify-between rounded-[6px] border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-left text-neutral-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-white"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Files size={14} className="text-[#b58ad7]" />
                          {t("file_manager.editor.search_in_files", "Search in Files")}
                        </span>
                        <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-neutral-400">
                          Ctrl+Shift+F
                        </kbd>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTerminalOpen(true)}
                        className="flex items-center justify-between rounded-[6px] border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-left text-neutral-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-white"
                      >
                        <span className="inline-flex items-center gap-2">
                          <SquareTerminal size={14} className="text-[#73c991]" />
                          {t("file_manager.editor.open_terminal_dock", "Toggle Terminal")}
                        </span>
                        <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-neutral-400">
                          Ctrl+`
                        </kbd>
                      </button>
                    </div>

                    {recentFiles.length > 0 && (
                      <div className="w-full max-w-sm">
                        <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-medium text-neutral-500">
                          <Clock size={12} />
                          <span>{t("file_manager.editor.recent_files", "Recent Files")}</span>
                        </div>
                        <div className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
                          {recentFiles.slice(0, 6).map((path) => (
                            <button
                              key={path}
                              type="button"
                              onClick={() => void openQuickPath(path)}
                              title={path}
                              className="flex items-center gap-2 rounded-[5px] border-0 bg-transparent px-2 py-1 text-left text-xs text-neutral-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                            >
                              <FileTypeIcon name={remoteBasename(path)} size={14} />
                              <span className="truncate font-medium">{remoteBasename(path)}</span>
                              <span className="min-w-0 flex-1 truncate text-right text-[10px] text-neutral-500">
                                {remoteDirname(path)}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {activeDocument && !activeDocument.loading && activeDocument.kind === "text" && (
                  <Suspense
                    fallback={
                      <div className="relative h-full w-full overflow-auto bg-[#1e1e1e]">
                        <div className="sticky top-2 z-10 float-right mr-3 inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] bg-[#161616]/90 px-2.5 py-1 text-[11px] text-neutral-300 shadow-lg backdrop-blur-sm">
                          <Loader2 size={12} className="animate-spin text-[#55a7e0]" />
                          <span>{t("file_manager.editor.loading_editor", "Loading code editor...")}</span>
                        </div>
                        <pre
                          className={`m-0 px-4 py-2 text-[14px] leading-[21px] text-[#d4d4d4] ${
                            wordWrap ? "whitespace-pre-wrap break-words" : "whitespace-pre"
                          }`}
                          style={{ fontFamily }}
                        >
                          {activeDocument.content}
                        </pre>
                      </div>
                    }
                  >
                    <LazyMonacoCodeEditor
                      ref={editorRef}
                      modelPath={`${uuid}:${activeDocument.path}`}
                      language={activeDocument.language}
                      value={activeDocument.content}
                      fontFamily={fontFamily}
                      fontSize={editorFontSize}
                      showMinimap={showMinimap}
                      tabSize={tabSize}
                      wordWrap={wordWrap}
                      initialRevealLine={pendingRevealLineRef.current}
                      onChange={(value) => {
                        const path = activeDocument.path;
                        if (programmaticEditorValueRef.current === value) {
                          programmaticEditorValueRef.current = null;
                          return;
                        }
                        setDocuments((current) =>
                          current.map((document) =>
                            document.path === path ? { ...document, content: value } : document,
                          ),
                        );
                      }}
                      onSaveActive={() => saveActiveRef.current()}
                      onSaveAll={() => saveAllRef.current()}
                      onSwitchDocument={switchDocument}
                      onCursorChange={(line, column, selectedChars) =>
                        cursorStore.set(line, column, selectedChars)
                      }
                      onEditorStateChange={(nextState) => {
                        editorStateRef.current = nextState;
                      }}
                      onContextMenu={(x, y) => setTextContextMenu({ x, y })}
                    />
                  </Suspense>
                )}
                {activeDocument?.kind === "image" && (
                  <div
                    className={`flex h-full items-center justify-center overflow-auto p-6 ${
                      hasBackground ? "bg-transparent" : "bg-[#1e1e1e]"
                    }`}
                  >
                    <img
                      key={activeDocument.path}
                      src={mediaUrl}
                      alt={activeDocument.name}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                )}
                {activeDocument?.kind === "audio" && (
                  <div
                    className={`flex h-full items-center justify-center p-6 ${
                      hasBackground ? "bg-transparent" : "bg-[#1e1e1e]"
                    }`}
                  >
                    <audio key={activeDocument.path} controls src={mediaUrl} className="w-full max-w-2xl" />
                  </div>
                )}
                {activeDocument?.kind === "video" && (
                  <div
                    className={`flex h-full items-center justify-center p-4 ${
                      hasBackground ? "bg-transparent" : "bg-black"
                    }`}
                  >
                    <video key={activeDocument.path} controls src={mediaUrl} className="max-h-full max-w-full" />
                  </div>
                )}
                {activeDocument?.kind === "pdf" && (
                  <iframe key={activeDocument.path} title={activeDocument.name} src={mediaUrl} className="h-full w-full border-0 bg-white" />
                )}
                {activeDocument?.kind === "office" && (
                  officePreviewError ? (
                    <div
                      className={`flex h-full flex-col items-center justify-center gap-3 text-xs text-[#a7a7a7] ${
                        hasBackground ? "bg-transparent" : "bg-[#1e1e1e]"
                      }`}
                    >
                      <Braces size={36} strokeWidth={1.25} />
                      <span>{t("file_manager.editor.preview_failed", "Unable to preview this file")}</span>
                      <a href={fileDownloadUrl(uuid, activeDocument.path)} className="text-xs text-[#75beff] hover:underline">
                        {t("file_manager.download", "Download")}
                      </a>
                    </div>
                  ) : officePreviewSrc ? (
                    <iframe
                      key={activeDocument.path}
                      title={activeDocument.name}
                      src={officePreviewSrc}
                      className="h-full w-full border-0 bg-white"
                    />
                  ) : (
                    <div
                      className={`flex h-full items-center justify-center gap-2 text-xs text-[#bbbbbb] ${
                        hasBackground ? "bg-transparent" : "bg-[#1e1e1e]"
                      }`}
                    >
                      <Loader2 size={14} className="animate-spin text-[#55a7e0]" />
                      <span>{t("loading", "Loading...")}</span>
                    </div>
                  )
                )}
                {activeDocument && !activeDocument.loading && activeDocument.kind === "html" && (
                  <iframe
                    key={`${activeDocument.path}:${htmlPreviewNonce}`}
                    title={activeDocument.name}
                    srcDoc={activeDocument.content}
                    sandbox="allow-scripts allow-forms allow-popups allow-modals"
                    className="h-full w-full border-0 bg-white"
                  />
                )}
                {activeDocument && !activeDocument.loading && activeDocument.kind === "markdown" && (
                  <div
                    data-theme="dark"
                    className={`km-editor-markdown-preview h-full w-full overflow-y-auto px-6 py-5 ${
                      hasBackground ? "bg-[#0d1117]/70 backdrop-blur-[4px]" : "bg-[#0d1117]"
                    }`}
                  >
                    <article className="markdown-body mx-auto max-w-4xl !bg-transparent !text-[#e6edf3]">
                      <Suspense
                        fallback={
                          <div className="flex items-center gap-2 text-xs text-neutral-400">
                            <Loader2 size={14} className="animate-spin text-[#55a7e0]" />
                            <span>{t("loading", "Loading...")}</span>
                          </div>
                        }
                      >
                        <LazyMarkdownRenderer>{activeDocument.content}</LazyMarkdownRenderer>
                      </Suspense>
                    </article>
                  </div>
                )}
                {activeDocument?.kind === "too-large" && (
                  <div className="flex h-full flex-col items-center justify-center gap-3 text-[#a7a7a7]">
                    <Braces size={40} strokeWidth={1.25} />
                    <span className="text-sm">{t("file_manager.editor.too_large_preview", "File is too large to preview")}</span>
                    <span className="text-xs text-neutral-400">{formatFileSize(activeDocument.size)}</span>
                    <a href={fileDownloadUrl(uuid, activeDocument.path)} className="text-xs text-[#75beff] hover:underline">
                      {t("file_manager.download", "Download")}
                    </a>
                  </div>
                )}
                {activeDocument?.kind === "error" && (
                  <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-[#a7a7a7]">
                    <Braces size={40} strokeWidth={1.25} />
                    <span className="text-sm">{t("file_manager.editor.preview_failed", "Unable to preview this file")}</span>
                    {activeDocument.errorMessage && (
                      <span className="max-w-full truncate text-xs text-neutral-400" title={activeDocument.errorMessage}>
                        {activeDocument.errorMessage}
                      </span>
                    )}
                    <a href={fileDownloadUrl(uuid, activeDocument.path)} className="text-xs text-[#75beff] hover:underline">
                      {t("file_manager.download", "Download")}
                    </a>
                  </div>
                )}
              </div>

              <div
                className={`flex h-6 shrink-0 items-center overflow-x-auto px-2 text-[11px] text-white [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
                  hasBackground ? "bg-[#007acc]/85 backdrop-blur-sm" : "bg-[#007acc]"
                }`}
              >
                <EditorCursorStatus
                  store={cursorStore}
                  onClick={openPositionDialog}
                  title={t("file_manager.editor.go_to_position", "Go to Line/Column")}
                />
                <button
                  type="button"
                  className="h-6 shrink-0 whitespace-nowrap border-0 bg-transparent px-2 text-[11px] text-white hover:bg-black/25"
                  onClick={(event) => openStatusMenu("spaces", event)}
                >
                  Spaces: {tabSize}
                </button>
                <button
                  type="button"
                  className="h-6 shrink-0 whitespace-nowrap px-2 text-[11px] text-white hover:bg-black/20"
                  onClick={(event) => openStatusMenu("encoding", event)}
                  title={t("file_manager.editor.encoding_hint", "Text encoding")}
                >
                  {REMOTE_TEXT_ENCODINGS.find((encoding) => encoding.value === activeDocument?.encoding)?.label ?? "UTF-8"}
                </button>
                <span className="shrink-0 whitespace-nowrap px-2">{activeDocument?.content.includes("\r\n") ? "CRLF" : "LF"}</span>
                <button
                  type="button"
                  className="h-6 shrink-0 whitespace-nowrap px-2 text-[11px] text-white hover:bg-black/20"
                  onClick={(event) => openStatusMenu("language", event)}
                >
                  {activeDocument?.language ?? "plaintext"}
                </button>
                <button
                  type="button"
                  className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap border-0 px-2 text-[11px] text-white hover:bg-black/25 ${
                    wordWrap ? "bg-black/20" : "bg-transparent"
                  }`}
                  onClick={() => setWordWrap((v) => !v)}
                  title={t("file_manager.editor.word_wrap", "Word Wrap")}
                >
                  <WrapText size={12} />
                  <span>{wordWrap ? "Wrap: On" : "Wrap: Off"}</span>
                </button>
                <button
                  type="button"
                  className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap border-0 px-2 text-[11px] text-white hover:bg-black/25 ${
                    terminalOpen ? "bg-black/20" : "bg-transparent"
                  }`}
                  onClick={() => setTerminalOpen((v) => !v)}
                  title={`${t("terminal.title", "Terminal")} (Ctrl+\`)`}
                >
                  <SquareTerminal size={12} />
                  <span>{t("terminal.title", "Terminal")}</span>
                </button>
                {activeDocument && (
                  <button
                    type="button"
                    className="ml-auto h-6 shrink-0 whitespace-nowrap border-0 bg-transparent px-2 text-[11px] text-white hover:bg-black/25"
                    onClick={(event) => openStatusMenu("openWith", event)}
                    title={t("file_manager.editor.open_with", "Open With")}
                  >
                    {t("file_manager.editor.open_with", "Open With")}: {openWithModeLabel(activeDocument.kind)}
                  </button>
                )}
                <span className={`${activeDocument ? "px-2" : "ml-auto px-2"} shrink-0 whitespace-nowrap`}>
                  {activeDocument ? formatFileSize(activeDocument.size) : ""}
                </span>
              </div>
            </main>

            {showOutline && canShowOutline && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t("file_manager.editor.outline", "Outline")}
                className={`h-full w-1 shrink-0 cursor-col-resize transition-colors hover:bg-[#55a7e0] focus-visible:bg-[#55a7e0] focus-visible:outline-none ${
                  hasBackground ? "bg-white/[0.08]" : "bg-[#2b2b2b]"
                }`}
                onPointerDown={(event) => handleDockResizeStart(event, "right")}
                onPointerMove={handleDockResizeMove}
                onPointerUp={handleDockResizeEnd}
                onPointerCancel={handleDockResizeEnd}
              />
            )}
            {showOutline && canShowOutline && (
              <aside
                className={`flex shrink-0 flex-col ${
                  hasBackground
                    ? "border-l border-white/[0.08] bg-[#121212]/55 backdrop-blur-[6px]"
                    : "border-l border-[#2b2b2b] bg-[#181818]"
                }`}
                style={{ width: outlineWidth }}
              >
                <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-3 text-[11px] font-semibold uppercase tracking-wide text-[#bbbbbb]">
                  <span className="inline-flex items-center gap-1.5">
                    <ListTree size={14} />
                    {t("file_manager.editor.outline", "Outline")}
                  </span>
                  {outline.length > 0 && (
                    <span className="rounded bg-white/[0.08] px-1 text-[10px] font-normal tabular-nums text-neutral-400">
                      {filteredOutline.length}
                    </span>
                  )}
                </div>
                {outline.length > 0 && (
                  <div className="flex shrink-0 items-center gap-1 border-b border-white/[0.06] px-2 py-1">
                    <Search size={11} className="shrink-0 text-neutral-500" />
                    <input
                      value={outlineFilter}
                      onChange={(event) => setOutlineFilter(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") setOutlineFilter("");
                      }}
                      placeholder={t("file_manager.editor.filter_outline", "Filter symbols...")}
                      className="h-5 min-w-0 flex-1 border-0 bg-transparent text-[11px] text-neutral-200 placeholder-neutral-500 outline-none"
                    />
                    {outlineFilter && (
                      <button
                        type="button"
                        onClick={() => setOutlineFilter("")}
                        className="inline-flex h-4 w-4 items-center justify-center border-0 bg-transparent text-neutral-400 hover:text-white"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                )}
                <div className="min-h-0 flex-1 overflow-auto pb-2 pt-1">
                  {outline.length === 0 ? (
                    <div className="px-3 py-4 text-xs text-neutral-400">
                      {t("file_manager.editor.no_symbols", "No symbols found")}
                    </div>
                  ) : filteredOutline.length === 0 ? (
                    <div className="px-3 py-4 text-xs text-neutral-500">
                      {t("file_manager.no_results", "No results")}
                    </div>
                  ) : (
                    outlineTree.map((node) => renderOutlineNode(node, 0))
                  )}
                </div>
                <EditorResourceMonitor uuid={uuid} />
              </aside>
            )}
          </div>
          {(terminalMounted || terminalOpen) && (
            <EditorTerminalPanel
              key={uuid}
              uuid={uuid}
              visible={terminalOpen}
              serverName={serverName}
              serverOs={serverOs}
              terminalSettings={resolvedSettings}
              hasBackground={hasBackground}
              onClose={() => setTerminalOpen(false)}
            />
          )}
        </div>

        <ConfirmDialog
          open={pendingClose !== null}
          title={t("file_manager.editor.unsaved_title", "Save changes?")}
          description={pendingClose?.kind === "tab"
            ? t("file_manager.editor.unsaved_file", {
                name: remoteBasename(pendingClose.path),
                defaultValue: `Save changes to ${remoteBasename(pendingClose.path)}?`,
              })
            : pendingClose?.kind === "tabs"
              ? t("file_manager.editor.unsaved_all", {
                  count: pendingClose.paths.filter((path) =>
                    documentsRef.current.some(
                      (document) =>
                        document.path === path &&
                        document.content !== document.savedContent,
                    ),
                  ).length,
                  defaultValue: `${pendingClose.paths.length} files have unsaved changes.`,
                })
              : pendingClose
                ? t("file_manager.editor.unsaved_all", {
                    count: dirtyDocuments.length,
                    defaultValue: `${dirtyDocuments.length} files have unsaved changes.`,
                  })
                : undefined}
          secondaryLabel={pendingClose
            ? t("file_manager.editor.dont_save", "Don't Save")
            : undefined}
          confirmLabel={pendingClose?.kind === "dialog" || pendingClose?.kind === "tabs"
            ? t("file_manager.editor.save_all", "Save All")
            : t("file_manager.editor.save", "Save")}
          cancelLabel={t("common.cancel", "Cancel")}
          submitting={savingPaths.size > 0}
          onSecondary={confirmDiscardAndClose}
          onConfirm={() => void confirmSaveAndClose()}
          onCancel={() => setPendingClose(null)}
        />

        <ConfirmDialog
          open={pendingEncodingReopen !== null}
          title={t("file_manager.editor.reopen_with_encoding_title", "Reopen with Encoding?")}
          description={pendingEncodingReopen
            ? t("file_manager.editor.reopen_with_encoding_description", {
                name: remoteBasename(pendingEncodingReopen.path),
                encoding: REMOTE_TEXT_ENCODINGS.find((item) => item.value === pendingEncodingReopen.encoding)?.label
                  ?? pendingEncodingReopen.encoding,
                defaultValue: `Reopen "${remoteBasename(pendingEncodingReopen.path)}" as ${REMOTE_TEXT_ENCODINGS.find((item) => item.value === pendingEncodingReopen.encoding)?.label ?? pendingEncodingReopen.encoding}? Unsaved changes will be discarded.`,
              })
            : undefined}
          confirmLabel={t("file_manager.editor.reopen", "Reopen")}
          cancelLabel={t("common.cancel", "Cancel")}
          destructive
          onConfirm={confirmReopenWithEncoding}
          onCancel={() => setPendingEncodingReopen(null)}
        />
    </div>
  );

  return windowMode ? editorInner : createPortal(editorInner, document.body);
};

export default FileEditorDialog;

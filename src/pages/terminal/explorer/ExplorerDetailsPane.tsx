import { useEffect, useRef, useState } from "react";
import {
  Copy,
  Download,
  FileCode2,
  Folder,
  FolderOpen,
  Info,
  KeyRound,
  Link2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  decodeRemoteTextBytes,
  detectRemoteTextEncoding,
  fileDownloadUrl,
  formatFileSize,
  previewKindForFile,
  type RemoteFileInfo,
} from "../fileManagerApi";
import type { RemoteFileService } from "../useRemoteFileService";
import { FileTypeIcon } from "../fileIcons";
import {
  formatExactBytes,
  formatExplorerDate,
  formatRwxString,
  getFileExtension,
  parseOctalMode,
  pathBasename,
  sumSelectedFileBytes,
} from "./explorerUtils";

const MAX_QUICK_TEXT_PREVIEW_BYTES = 128 * 1024;

interface ExplorerDetailsPaneProps {
  uuid: string;
  currentPath: string;
  allFiles: RemoteFileInfo[];
  selectedFiles: RemoteFileInfo[];
  width: number;
  fileService: RemoteFileService;
  onClose: () => void;
  onOpenFile: (file: RemoteFileInfo) => void;
  onDownload: (files: RemoteFileInfo[]) => void;
  onCopyPath: (files: RemoteFileInfo[]) => void;
  onOpenProperties: (file: RemoteFileInfo) => void;
}

export function ExplorerDetailsPane({
  uuid,
  currentPath,
  allFiles,
  selectedFiles,
  width,
  fileService,
  onClose,
  onOpenFile,
  onDownload,
  onCopyPath,
  onOpenProperties,
}: ExplorerDetailsPaneProps) {
  const { t } = useTranslation();
  const single = selectedFiles.length === 1 ? selectedFiles[0] : null;
  const previewKind = single && !single.is_dir ? previewKindForFile(single.path) : null;
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const loadTokenRef = useRef(0);

  useEffect(() => {
    const token = ++loadTokenRef.current;
    setTextPreview(null);
    setPreviewError(null);
    if (!single || single.is_dir || previewKind !== "text") {
      setPreviewLoading(false);
      return;
    }
    if (single.size > MAX_QUICK_TEXT_PREVIEW_BYTES) {
      setPreviewLoading(false);
      return;
    }
    setPreviewLoading(true);
    void fileService
      .read(single.path)
      .then((res) => {
        if (loadTokenRef.current !== token) return;
        const encoding = detectRemoteTextEncoding(res.bytes);
        const text = decodeRemoteTextBytes(res.bytes, encoding);
        setTextPreview(text.length > 6000 ? `${text.slice(0, 6000)}\n…` : text);
      })
      .catch((err) => {
        if (loadTokenRef.current !== token) return;
        setPreviewError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (loadTokenRef.current === token) setPreviewLoading(false);
      });
  }, [fileService, previewKind, single]);

  const folderCountAll = allFiles.filter((f) => f.is_dir).length;
  const fileCountAll = allFiles.length - folderCountAll;
  const totalBytesAll = sumSelectedFileBytes(allFiles);

  const parsedBits = single ? parseOctalMode(single.mode_octal || "") : null;
  const rwxText = parsedBits ? formatRwxString(parsedBits) : single?.mode || "-";

  return (
    <aside
      data-explorer-details-pane="true"
      style={{ width }}
      className="flex h-full shrink-0 flex-col overflow-hidden border-l border-white/[0.08] bg-black/18 text-xs text-neutral-200"
    >
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.08] px-3">
        <span className="flex items-center gap-1.5 font-medium text-neutral-200">
          <Info size={13} className="text-[#55a7e0]" />
          {t("file_manager.explorer.details_pane", "Details")}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close", "Close")}
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:bg-white/[0.10] hover:text-white"
        >
          <X size={13} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {selectedFiles.length === 0 && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col items-center gap-2 rounded-[8px] border border-white/[0.07] bg-white/[0.03] px-3 py-5 text-center">
              <FolderOpen size={40} strokeWidth={1.3} className="text-[#e5b567]" />
              <div className="max-w-full truncate text-sm font-medium text-white">
                {pathBasename(currentPath)}
              </div>
              <div className="max-w-full truncate font-mono text-[10px] text-neutral-400">
                {currentPath}
              </div>
            </div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">{t("file_manager.explorer.total_items", "Items")}</span>
                <span className="tabular-nums text-neutral-200">{allFiles.length}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">{t("file_manager.explorer.folders", "Folders")}</span>
                <span className="tabular-nums text-neutral-200">{folderCountAll}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">{t("file_manager.explorer.files", "Files")}</span>
                <span className="tabular-nums text-neutral-200">{fileCountAll}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">{t("file_manager.explorer.col_size", "Size")}</span>
                <span className="tabular-nums text-neutral-200">{formatFileSize(totalBytesAll)}</span>
              </div>
            </div>
          </div>
        )}

        {selectedFiles.length > 1 && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col items-center gap-2 rounded-[8px] border border-white/[0.07] bg-white/[0.03] px-3 py-5 text-center">
              <Folder size={38} strokeWidth={1.3} className="text-[#55a7e0]" />
              <div className="text-sm font-medium text-white">
                {selectedFiles.length} {t("file_manager.selected_items", "items selected")}
              </div>
              <div className="text-[11px] text-neutral-400">
                {formatFileSize(sumSelectedFileBytes(selectedFiles))}
              </div>
            </div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex justify-between">
                <span className="text-neutral-400">{t("file_manager.explorer.folders", "Folders")}</span>
                <span className="tabular-nums">{selectedFiles.filter((f) => f.is_dir).length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-400">{t("file_manager.explorer.files", "Files")}</span>
                <span className="tabular-nums">{selectedFiles.filter((f) => !f.is_dir).length}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {selectedFiles.some((f) => !f.is_dir) && (
                <button
                  type="button"
                  onClick={() => onDownload(selectedFiles)}
                  className="inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[5px] border border-white/[0.12] bg-white/[0.06] px-2 text-[11px] text-neutral-100 hover:bg-white/[0.12]"
                >
                  <Download size={12.5} />
                  {t("file_manager.download", "Download")}
                </button>
              )}
              <button
                type="button"
                onClick={() => onCopyPath(selectedFiles)}
                className="inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[5px] border border-white/[0.12] bg-white/[0.06] px-2 text-[11px] text-neutral-100 hover:bg-white/[0.12]"
              >
                <Copy size={12.5} />
                {t("file_manager.copy_paths", "Copy paths")}
              </button>
            </div>
          </div>
        )}

        {single && (
          <div className="flex flex-col gap-3">
            {/* Visual Preview / Icon Header */}
            {previewKind === "image" ? (
              <div className="flex flex-col items-center gap-2 overflow-hidden rounded-[8px] border border-white/[0.08] bg-black/40 p-2">
                <img
                  src={fileDownloadUrl(uuid, single.path, true)}
                  alt={single.name}
                  className="max-h-[180px] w-full rounded object-contain"
                />
                <div className="max-w-full truncate text-xs font-medium text-white">
                  {single.name}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 rounded-[8px] border border-white/[0.07] bg-white/[0.03] px-3 py-4 text-center">
                <FileTypeIcon name={single.name} isDir={single.is_dir} size={38} />
                <div className="max-w-full break-all text-xs font-medium text-white">
                  {single.name}
                </div>
                <div className="text-[10px] uppercase tracking-wider text-neutral-400">
                  {single.is_symlink
                    ? t("file_manager.explorer.type_symlink", "Symbolic Link")
                    : single.is_dir
                      ? t("file_manager.explorer.type_folder", "Folder")
                      : getFileExtension(single.name)
                        ? `${getFileExtension(single.name).toUpperCase()} ${t("file_manager.explorer.type_file_suffix", "File")}`
                        : t("file_manager.explorer.type_file", "File")}
                </div>
              </div>
            )}

            {/* Quick Text Preview */}
            {previewKind === "text" && single.size <= MAX_QUICK_TEXT_PREVIEW_BYTES && (
              <div className="overflow-hidden rounded-[6px] border border-white/[0.08] bg-black/45">
                <div className="border-b border-white/[0.06] px-2 py-1 text-[10px] font-medium text-neutral-400">
                  {t("file_manager.editor.preview", "Preview")}
                </div>
                {previewLoading ? (
                  <div className="px-2 py-3 text-[10px] text-neutral-500">
                    {t("file_manager.loading", "Loading...")}
                  </div>
                ) : previewError ? (
                  <div className="px-2 py-2 text-[10px] text-[#f48771]">{previewError}</div>
                ) : (
                  <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-all p-2 font-mono text-[10px] leading-[1.45] text-neutral-300">
                    {textPreview || t("file_manager.explorer.empty_file", "(Empty file)")}
                  </pre>
                )}
              </div>
            )}

            {/* Metadata */}
            <div className="space-y-1.5 rounded-[6px] border border-white/[0.07] bg-white/[0.02] p-2.5 text-[11px]">
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] text-neutral-400">{t("file_manager.path", "Path")}</span>
                <span className="break-all font-mono text-[10.5px] text-neutral-200">
                  {single.path}
                </span>
              </div>
              {single.is_symlink && single.target && (
                <div className="flex flex-col gap-0.5 pt-1">
                  <span className="flex items-center gap-1 text-[10px] text-[#6a9955]">
                    <Link2 size={10} />
                    {t("file_manager.explorer.symlink_target", "Link target")}
                  </span>
                  <span className="break-all font-mono text-[10.5px] text-neutral-200">
                    {single.target}
                  </span>
                </div>
              )}
              {!single.is_dir && (
                <div className="flex justify-between gap-2 pt-1">
                  <span className="text-neutral-400">{t("file_manager.explorer.col_size", "Size")}</span>
                  <span className="text-right tabular-nums text-neutral-200">
                    {formatFileSize(single.size)} ({formatExactBytes(single.size)})
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">{t("file_manager.explorer.col_modified", "Date modified")}</span>
                <span className="tabular-nums text-neutral-200">
                  {formatExplorerDate(single.modified_at)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">{t("file_manager.mode", "Permissions")}</span>
                <span className="font-mono text-neutral-200">
                  {single.mode_octal || "-"} ({rwxText})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">{t("file_manager.owner", "Owner")}</span>
                <span className="font-mono text-neutral-200">
                  {single.owner || single.uid}:{single.group || single.gid}
                </span>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex flex-col gap-1.5">
              {!single.is_dir && (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenFile(single)}
                    className="inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[5px] border border-[#55a7e0]/40 bg-[#55a7e0]/18 px-2 text-[11px] font-medium text-white hover:bg-[#55a7e0]/28"
                  >
                    <FileCode2 size={12.5} />
                    {t("file_manager.explorer.edit", "Edit")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDownload([single])}
                    className="inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[5px] border border-white/[0.12] bg-white/[0.06] px-2 text-[11px] text-neutral-100 hover:bg-white/[0.12]"
                  >
                    <Download size={12.5} />
                    {t("file_manager.download", "Download")}
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => onOpenProperties(single)}
                className="inline-flex h-7 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[5px] border border-white/[0.12] bg-white/[0.05] px-2 text-[11px] text-neutral-200 hover:bg-white/[0.10] hover:text-white"
              >
                <KeyRound size={12.5} />
                {t("file_manager.explorer.properties", "Properties")}
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

export default ExplorerDetailsPane;

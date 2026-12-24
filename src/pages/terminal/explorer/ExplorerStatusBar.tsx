import { LayoutGrid, Table2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatFileSize, type RemoteFileInfo } from "../fileManagerApi";
import type { ExplorerClipboardState, ExplorerViewMode } from "./explorerTypes";
import { sumSelectedFileBytes } from "./explorerUtils";

interface ExplorerStatusBarProps {
  totalCount: number;
  selectedFiles: RemoteFileInfo[];
  clipboard: ExplorerClipboardState | null;
  viewMode: ExplorerViewMode;
  loading: boolean;
  onViewModeChange: (mode: ExplorerViewMode) => void;
  onClearClipboard: () => void;
}

export function ExplorerStatusBar({
  totalCount,
  selectedFiles,
  clipboard,
  viewMode,
  loading,
  onViewModeChange,
  onClearClipboard,
}: ExplorerStatusBarProps) {
  const { t } = useTranslation();
  const selectedBytes = sumSelectedFileBytes(selectedFiles);
  const hasFilesSelected = selectedFiles.some((item) => !item.is_dir);

  return (
    <footer
      data-explorer-statusbar="true"
      className="flex h-7 shrink-0 items-center gap-3 border-t border-white/[0.08] bg-[#1a1c21]/90 px-3 text-[11px] text-neutral-400 select-none"
    >
      <span className="tabular-nums">
        {t("file_manager.explorer.items_count", {
          count: totalCount,
          defaultValue: `${totalCount} items`,
        })}
      </span>

      {selectedFiles.length > 0 && (
        <>
          <span className="h-3 w-px bg-white/[0.12]" aria-hidden="true" />
          <span className="tabular-nums text-neutral-200">
            {t("file_manager.explorer.selected_count", {
              count: selectedFiles.length,
              defaultValue: `${selectedFiles.length} selected`,
            })}
            {hasFilesSelected ? ` (${formatFileSize(selectedBytes)})` : ""}
          </span>
        </>
      )}

      {clipboard && (
        <>
          <span className="h-3 w-px bg-white/[0.12]" aria-hidden="true" />
          <span className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-neutral-300">
            {clipboard.cut
              ? t("file_manager.cut_to_clipboard", {
                  count: clipboard.paths.length,
                  defaultValue: `Cut ${clipboard.paths.length}`,
                })
              : t("file_manager.copied_to_clipboard", {
                  count: clipboard.paths.length,
                  defaultValue: `Copied ${clipboard.paths.length}`,
                })}
            <button
              type="button"
              onClick={onClearClipboard}
              aria-label={t("common.cancel", "Clear")}
              className="ml-0.5 inline-flex cursor-pointer items-center border-0 bg-transparent text-neutral-400 hover:text-white"
            >
              <X size={10} />
            </button>
          </span>
        </>
      )}

      {loading && (
        <span className="text-[10px] text-[#55a7e0]">
          {t("file_manager.loading", "Loading...")}
        </span>
      )}

      <div className="ml-auto flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => onViewModeChange("details")}
          title={t("file_manager.explorer.view_details", "Details")}
          aria-pressed={viewMode === "details"}
          className={`inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border-0 transition-colors ${
            viewMode === "details"
              ? "bg-white/[0.14] text-white"
              : "bg-transparent text-neutral-400 hover:text-white"
          }`}
        >
          <Table2 size={12} />
        </button>
        <button
          type="button"
          onClick={() => onViewModeChange("grid-md")}
          title={t("file_manager.explorer.view_grid_md", "Medium icons")}
          aria-pressed={viewMode === "grid-md" || viewMode === "grid-lg"}
          className={`inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border-0 transition-colors ${
            viewMode === "grid-md" || viewMode === "grid-lg"
              ? "bg-white/[0.14] text-white"
              : "bg-transparent text-neutral-400 hover:text-white"
          }`}
        >
          <LayoutGrid size={12} />
        </button>
      </div>
    </footer>
  );
}

export default ExplorerStatusBar;

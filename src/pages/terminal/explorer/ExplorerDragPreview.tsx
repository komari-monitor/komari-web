import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Ban, Pin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { FileTypeIcon } from "../fileIcons";
import {
  fileDownloadUrl,
  previewKindForFile,
  type RemoteFileInfo,
} from "../fileManagerApi";
import {
  getRemoteDropIndicator,
  setRemoteDropIndicator,
  subscribeRemoteDropIndicator,
  type RemoteDropIndicator,
} from "../desktop/remoteFileDrag";

interface ExplorerDragPreviewProps {
  uuid: string;
  files: RemoteFileInfo[];
  startX: number;
  startY: number;
  onEnd: () => void;
}

const CARD_SIZE = 48;
const PILL_EST_WIDTH = 176;
const PILL_GAP = 10;

const computeTransform = (x: number, y: number): { left: number; top: number; pillLeftSide: boolean } => {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const flipBelow = y < CARD_SIZE + 24;
  const left = Math.max(8, Math.min(vw - CARD_SIZE - 12, x - CARD_SIZE / 2));
  const top = flipBelow
    ? Math.min(vh - CARD_SIZE - 12, y + 18)
    : Math.max(8, y - CARD_SIZE - 12);
  const pillLeftSide = left + CARD_SIZE + PILL_GAP + PILL_EST_WIDTH > vw - 8;
  return { left, top, pillLeftSide };
};

export function ExplorerDragPreview({
  uuid,
  files,
  startX,
  startY,
  onEnd,
}: ExplorerDragPreviewProps) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const lastPointerRef = useRef({ x: startX, y: startY });
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;
  const [indicator, setIndicator] = useState<RemoteDropIndicator | null>(() =>
    getRemoteDropIndicator(),
  );
  const [thumbLoaded, setThumbLoaded] = useState(false);

  const primary = files[0];
  const count = files.length;
  const isImage = Boolean(primary && !primary.is_dir && previewKindForFile(primary.path) === "image");
  const thumbUrl = isImage && primary ? fileDownloadUrl(uuid, primary.path, true) : null;

  useEffect(() => {
    setThumbLoaded(false);
  }, [thumbUrl]);

  useEffect(() => subscribeRemoteDropIndicator(setIndicator), []);

  const positionAt = useCallback((x: number, y: number) => {
    lastPointerRef.current = { x, y };
    const el = rootRef.current;
    if (!el) return;
    const { left, top, pillLeftSide } = computeTransform(x, y);
    el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;

    const pillEl = pillRef.current;
    if (pillEl) {
      pillEl.style.top = "50%";
      pillEl.style.bottom = "auto";
      pillEl.style.transform = "translateY(-50%)";
      if (pillLeftSide) {
        pillEl.style.left = "auto";
        pillEl.style.right = `${CARD_SIZE + PILL_GAP}px`;
      } else {
        pillEl.style.left = `${CARD_SIZE + PILL_GAP}px`;
        pillEl.style.right = "auto";
      }
    }
  }, []);

  useLayoutEffect(() => {
    positionAt(lastPointerRef.current.x, lastPointerRef.current.y);
  }, [indicator, positionAt]);

  useEffect(() => {
    positionAt(startX, startY);

    const handleDragOverCapture = (event: DragEvent) => {
      if (event.clientX === 0 && event.clientY === 0) return;
      positionAt(event.clientX, event.clientY);
    };

    const handleDragOverBubble = (event: DragEvent) => {
      if (!event.defaultPrevented) {
        setRemoteDropIndicator(null);
      }
    };

    const handleFinish = () => {
      setRemoteDropIndicator(null);
      onEndRef.current();
    };

    window.addEventListener("dragover", handleDragOverCapture, true);
    window.addEventListener("dragover", handleDragOverBubble, false);
    window.addEventListener("dragend", handleFinish, true);
    window.addEventListener("drop", handleFinish, true);
    return () => {
      window.removeEventListener("dragover", handleDragOverCapture, true);
      window.removeEventListener("dragover", handleDragOverBubble, false);
      window.removeEventListener("dragend", handleFinish, true);
      window.removeEventListener("drop", handleFinish, true);
    };
  }, [positionAt, startX, startY]);

  if (!primary || typeof document === "undefined") return null;

  const badgeText =
    indicator?.kind === "move" && indicator.label
      ? t("file_manager.explorer.drag_move_to", {
          target: indicator.label,
          defaultValue: `Move to ${indicator.label}`,
        })
      : indicator?.kind === "pin"
        ? t("file_manager.explorer.drag_pin_to_quick_access", "Pin to Quick access")
        : indicator?.kind === "blocked"
          ? indicator.label || t("file_manager.explorer.drag_cannot_move", "Cannot move here")
          : null;

  const initialPos = computeTransform(startX, startY);

  return createPortal(
    <div
      ref={rootRef}
      data-explorer-drag-preview="true"
      aria-hidden="true"
      style={{
        width: CARD_SIZE,
        height: CARD_SIZE,
        transform: `translate3d(${Math.round(initialPos.left)}px, ${Math.round(initialPos.top)}px, 0)`,
      }}
      className="pointer-events-none fixed left-0 top-0 z-[100040] select-none"
    >
      {/* Stacked back cards for multi-file drags */}
      {count >= 3 && (
        <div className="absolute inset-0 -translate-x-1.5 -translate-y-1 -rotate-[8deg] rounded-[9px] border border-white/[0.14] bg-[#2a2e38]/80 shadow-md" />
      )}
      {count >= 2 && (
        <div className="absolute inset-0 translate-x-1 -translate-y-0.5 rotate-[6deg] rounded-[9px] border border-white/[0.16] bg-[#242832]/88 shadow-md" />
      )}

      {/* Front thumbnail / icon card */}
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[9px] border border-white/[0.22] bg-[#1e2128]/92 shadow-[0_10px_26px_rgba(0,0,0,0.58)] backdrop-blur-md">
        <FileTypeIcon
          name={primary.name}
          isDir={primary.is_dir}
          size={26}
          className={thumbUrl && thumbLoaded ? "opacity-0" : "opacity-100"}
        />
        {thumbUrl && (
          <img
            src={thumbUrl}
            alt=""
            draggable={false}
            onLoad={() => setThumbLoaded(true)}
            className={`absolute inset-1 h-[calc(100%-8px)] w-[calc(100%-8px)] rounded-[5px] object-cover transition-opacity duration-100 ${
              thumbLoaded ? "opacity-100" : "opacity-0"
            }`}
          />
        )}
      </div>

      {/* Multi-selection count badge */}
      {count > 1 && (
        <div className="absolute -left-2 -top-2 flex h-[19px] min-w-[19px] items-center justify-center rounded-full border border-[#0c141d] bg-[#55a7e0] px-1 text-[10px] font-bold leading-none text-[#07111b] shadow-md">
          {count}
        </div>
      )}

      {/* Windows 11-style floating action pill ("↗ Move to <folder>") */}
      {indicator && badgeText && (
        <div
          ref={pillRef}
          data-explorer-drop-badge={indicator.kind}
          style={{
            top: "50%",
            transform: "translateY(-50%)",
            ...(initialPos.pillLeftSide
              ? { right: `${CARD_SIZE + PILL_GAP}px` }
              : { left: `${CARD_SIZE + PILL_GAP}px` }),
          }}
          className={`absolute flex max-w-[240px] items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-2.5 py-1 text-[11.5px] font-medium shadow-[0_8px_24px_rgba(0,0,0,0.52)] backdrop-blur-xl ${
            indicator.kind === "blocked"
              ? "border-white/[0.14] bg-[#202227]/94 text-neutral-400"
              : indicator.kind === "pin"
                ? "border-[#e5c07b]/40 bg-[#232018]/94 text-[#f5e3ba]"
                : "border-[#55a7e0]/45 bg-[#1b222c]/95 text-neutral-50"
          }`}
        >
          {indicator.kind === "move" && (
            <ArrowUpRight size={13} className="shrink-0 text-[#6cb6ff]" />
          )}
          {indicator.kind === "pin" && (
            <Pin size={12} className="shrink-0 text-[#e5c07b]" />
          )}
          {indicator.kind === "blocked" && (
            <Ban size={12} className="shrink-0 text-neutral-400" />
          )}
          <span className="truncate">{badgeText}</span>
        </div>
      )}
    </div>,
    document.body,
  );
}

export default ExplorerDragPreview;

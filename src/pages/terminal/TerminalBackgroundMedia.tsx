import { useEffect, useRef, useState } from "react";
import { isLikelyVideoUrl } from "./terminalDefaults";

export interface TerminalBackgroundMediaProps {
  url: string;
  offsetX: number;
  offsetY: number;
  scale: number;
  opacity: number;
  blur: number;
}

const isLikelyAnimatedImage = (url: string) =>
  /\.(?:gif|apng)(?:$|[?#])|^data:image\/gif/i.test(url.trim());

let cachedSupportsCanvasFilter: boolean | null = null;

const supportsCanvasFilter = () => {
  if (typeof document === "undefined") return false;
  if (cachedSupportsCanvasFilter === null) {
    const probe = document.createElement("canvas");
    const ctx = probe.getContext("2d");
    cachedSupportsCanvasFilter = Boolean(ctx && typeof ctx.filter === "string");
  }
  return cachedSupportsCanvasFilter;
};

const TerminalBackgroundMedia = ({
  url,
  offsetX,
  offsetY,
  scale,
  opacity,
  blur,
}: TerminalBackgroundMediaProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loadedImgRef = useRef<{ url: string; img: HTMLImageElement } | null>(null);

  const [mode, setMode] = useState<"image" | "video">(() =>
    isLikelyVideoUrl(url) ? "video" : "image",
  );
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [imgVersion, setImgVersion] = useState(0);
  const [canvasReadyKey, setCanvasReadyKey] = useState<string | null>(null);
  const [canvasFailedUrl, setCanvasFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    setMode(isLikelyVideoUrl(url) ? "video" : "image");
    setCanvasFailedUrl(null);
    setCanvasReadyKey(null);
    if (loadedImgRef.current && loadedImgRef.current.url !== url) {
      loadedImgRef.current = null;
    }
  }, [url]);

  const canUseCanvas =
    mode === "image" &&
    blur > 0 &&
    Boolean(url) &&
    !isLikelyAnimatedImage(url) &&
    canvasFailedUrl !== url &&
    supportsCanvasFilter();

  // Track viewport/container size only when using Canvas2D blur cache
  useEffect(() => {
    if (!canUseCanvas) return;
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [canUseCanvas]);

  // Pre-load image once per URL (no crossOrigin attribute, no pixel readback)
  useEffect(() => {
    if (!canUseCanvas) return;
    if (loadedImgRef.current?.url === url) return;
    let cancelled = false;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        setCanvasFailedUrl(url);
        return;
      }
      loadedImgRef.current = { url, img };
      setImgVersion((v) => v + 1);
    };
    img.onerror = () => {
      if (cancelled) return;
      setCanvasFailedUrl(url);
      setMode("video");
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [canUseCanvas, url]);

  const drawKey = `${url}|${size.width}x${size.height}|${offsetX}|${offsetY}|${scale}|${blur}|${imgVersion}`;

  // Bake blurred static bitmap once into a viewport-sized Canvas2D (no getImageData/toDataURL)
  useEffect(() => {
    if (!canUseCanvas) return;
    const loaded = loadedImgRef.current;
    const canvas = canvasRef.current;
    if (!loaded || loaded.url !== url || !canvas || size.width <= 0 || size.height <= 0) {
      return;
    }
    const { width, height } = size;
    const ctx = canvas.getContext("2d");
    if (!ctx || typeof ctx.filter !== "string") {
      setCanvasFailedUrl(url);
      return;
    }
    try {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;

      const bleed = Math.ceil(blur * 3) + 2;
      const boxW = width + bleed * 2;
      const boxH = height + bleed * 2;
      const imgRatio = loaded.img.naturalWidth / loaded.img.naturalHeight;
      const boxRatio = boxW / boxH;
      let drawW = boxW;
      let drawH = boxH;
      if (imgRatio > boxRatio) {
        drawW = boxH * imgRatio;
      } else {
        drawH = boxW / imgRatio;
      }

      ctx.save();
      ctx.clearRect(0, 0, width, height);
      ctx.filter = `blur(${blur}px)`;
      ctx.translate(
        width * 0.5 + (offsetX / 100) * boxW,
        height * 0.5 + (offsetY / 100) * boxH,
      );
      ctx.scale(scale / 100, scale / 100);
      ctx.drawImage(loaded.img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      ctx.restore();
      setCanvasReadyKey(drawKey);
    } catch {
      setCanvasFailedUrl(url);
    }
  }, [blur, canUseCanvas, drawKey, imgVersion, offsetX, offsetY, scale, size, url]);

  const useCanvasLayer = canUseCanvas && canvasReadyKey === drawKey;
  const clampedOpacity = Math.max(0, Math.min(1, opacity / 100));

  // CSS filter: blur(r) 在元素边缘外部采样透明像素，扩展 >= 3r 外边距并由外层 overflow-hidden 裁剪，
  // 避免大模糊半径下四边出现黑边。
  const bleed = blur > 0 ? Math.ceil(blur * 3) + 2 : 0;
  const mediaStyle = {
    transform: `translate3d(${offsetX}%, ${offsetY}%, 0) scale(${scale / 100})`,
    transformOrigin: "center center",
    opacity: clampedOpacity,
    filter: blur > 0 ? `blur(${blur}px)` : undefined,
    willChange: blur > 0 ? "transform" : undefined,
  };

  return (
    <div
      ref={containerRef}
      className="km-terminal-background pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
      style={{ contain: "strict" }}
      aria-hidden="true"
    >
      {canUseCanvas && (
        <canvas
          ref={canvasRef}
          data-bg-canvas-cached={useCanvasLayer ? "true" : "false"}
          className="absolute inset-0 h-full w-full"
          style={{
            opacity: useCanvasLayer ? clampedOpacity : 0,
          }}
        />
      )}

      {!useCanvasLayer && (
        <div
          className="absolute"
          style={{
            inset: bleed > 0 ? `-${bleed}px` : 0,
          }}
        >
          {mode === "video" ? (
            <video
              key={url}
              src={url}
              autoPlay
              loop
              muted
              playsInline
              className="h-full w-full object-cover"
              style={mediaStyle}
            />
          ) : (
            <img
              key={url}
              src={url}
              alt=""
              draggable={false}
              onError={() => setMode("video")}
              className="h-full w-full object-cover"
              style={mediaStyle}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default TerminalBackgroundMedia;

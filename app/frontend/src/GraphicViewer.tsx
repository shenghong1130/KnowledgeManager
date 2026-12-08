import { useEffect, useRef, useState, ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Maximize,
  Minimize,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

/** An isolated viewport: panning and zooming never transform the reader. */
export function GraphicViewer({
  children,
  label,
  onClose,
  embedded = false,
}: {
  children: ReactNode;
  label: string;
  onClose?: () => void;
  embedded?: boolean;
}) {
  const [scale, setScale] = useState(1),
    [pan, setPan] = useState({ x: 0, y: 0 }),
    [full, setFull] = useState(!embedded);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(
    null,
  );
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || full) {
        e.preventDefault();
        setScale((s) =>
          Math.max(0.15, Math.min(8, s * (e.deltaY < 0 ? 1.1 : 1 / 1.1))),
        );
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [full]);
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        embedded ? setFull(false) : onClose?.();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [full, embedded, onClose]);
  function zoom(factor: number) {
    setScale((s) => Math.max(0.15, Math.min(8, s * factor)));
  }
  const view = (
    <section
      className={"graphic-viewer " + (full ? "graphic-fullscreen" : "")}
      role={full ? "dialog" : undefined}
      aria-modal={full || undefined}
      aria-label={label}
    >
      <div className="graphic-tools">
        <span>{label}</span>
        <button title="缩小图形" onClick={() => zoom(1 / 1.25)}>
          <ZoomOut size={15} />
        </button>
        <output>{Math.round(scale * 100)}%</output>
        <button title="放大图形" onClick={() => zoom(1.25)}>
          <ZoomIn size={15} />
        </button>
        <button
          title="重置图形"
          onClick={() => {
            setScale(1);
            setPan({ x: 0, y: 0 });
          }}
        >
          <RotateCcw size={14} />
        </button>
        {embedded && (
          <button
            title={full ? "退出图形全屏" : "全屏查看图形"}
            onClick={() => setFull(!full)}
          >
            {full ? <Minimize size={15} /> : <Maximize size={15} />}
          </button>
        )}
        {(!embedded || full) && (
          <button
            title="关闭预览"
            onClick={() => (embedded ? setFull(false) : onClose?.())}
          >
            <X size={17} />
          </button>
        )}
      </div>
      <div
        ref={viewport}
        className="graphic-viewport"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d)
            setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <div
          className="graphic-stage"
          style={{
            transform: `translate(${pan.x}px,${pan.y}px) scale(${scale})`,
          }}
        >
          {children}
        </div>
      </div>
      <small className="graphic-hint">
        拖动平移 · 按钮缩放{full ? " · Esc 关闭" : " · Ctrl + 滚轮缩放"}
      </small>
    </section>
  );
  return full ? createPortal(view, document.body) : view;
}

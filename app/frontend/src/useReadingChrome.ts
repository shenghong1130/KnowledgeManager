import { RefObject, useCallback, useEffect, useRef, useState } from "react";

export function useReadingChrome(
  reader: RefObject<HTMLDivElement | null>,
  {
    enabled,
    blocked,
    documentId,
  }: { enabled: boolean; blocked: boolean; documentId?: number },
) {
  const [hidden, setHidden] = useState(false),
    [activeHeading, setActiveHeading] = useState("");
  const ignoreUntil = useRef(0);
  const reveal = useCallback(() => {
    ignoreUntil.current = performance.now() + 320;
    setHidden(false);
  }, []);
  const hold = useCallback(() => {
    ignoreUntil.current = performance.now() + 1200;
    setHidden(false);
  }, []);
  useEffect(() => {
    if (!enabled || blocked) reveal();
  }, [enabled, blocked, reveal]);
  useEffect(() => {
    reveal();
    const el = reader.current;
    if (!el) return;
    let last = el.scrollTop,
      accumulated = 0,
      previousTop = el.getBoundingClientRect().top;
    ignoreUntil.current = performance.now() + 700;
    const scroll = () => {
      const y = el.scrollTop,
        delta = y - last;
      last = y;
      const headings = Array.from(
        el.querySelectorAll<HTMLElement>(
          ".markdown-body h1,.markdown-body h2,.markdown-body h3,.markdown-body h4,.markdown-body h5,.markdown-body h6",
        ),
      );
      const top = el.getBoundingClientRect().top + 85;
      setActiveHeading(
        (
          headings.filter((h) => h.getBoundingClientRect().top <= top).at(-1) ||
          headings[0]
        )?.id || "",
      );
      if (y < 28) {
        setHidden(false);
        accumulated = 0;
        return;
      }
      const focus = document.activeElement;
      if (
        !enabled ||
        blocked ||
        performance.now() < ignoreUntil.current ||
        focus?.matches('input,textarea,[contenteditable="true"]')
      )
        return;
      if (Math.sign(delta) !== Math.sign(accumulated)) accumulated = 0;
      accumulated += delta;
      if (accumulated > 110 && y > 150) {
        ignoreUntil.current = performance.now() + 300;
        setHidden(true);
        accumulated = 0;
      }
      if (accumulated < -65) {
        ignoreUntil.current = performance.now() + 300;
        setHidden(false);
        accumulated = 0;
      }
    };
    // Compensate each animation frame of toolbar reflow, keeping visible prose anchored.
    const observer = new ResizeObserver(() => {
      const top = el.getBoundingClientRect().top,
        delta = top - previousTop;
      previousTop = top;
      if (Math.abs(delta) > 0.2 && el.scrollTop > 0) {
        ignoreUntil.current = performance.now() + 260;
        el.scrollTop = Math.max(0, el.scrollTop + delta);
        last = el.scrollTop;
      }
    });
    observer.observe(el);
    el.addEventListener("scroll", scroll, { passive: true });
    scroll();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", scroll);
    };
  }, [reader, enabled, blocked, documentId, reveal]);
  return { hidden, reveal, hold, activeHeading };
}

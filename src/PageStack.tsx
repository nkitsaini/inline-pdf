import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import type { createEngine, Edits, Change } from "./engine.js";
type Engine = Awaited<ReturnType<typeof createEngine>>;
type Size = { width: number; height: number };
type Props = {
  engine: Engine;
  bytes: Uint8Array;
  edits: Edits;
  sizes: Size[];
  scale: number;
  index: number;
  jump: number;
  viewport: RefObject<HTMLDivElement | null>;
  activate: (page: number) => boolean;
  children: ReactNode;
};
const empty: Change[] = [];
// Keep a bounded number of bitmaps alive. The page containing the cursor
// owns the editing layer, while adjacent pages only need a rendered canvas.
function Tile({
  engine,
  bytes,
  index,
  changes,
  scale,
}: {
  engine: Engine;
  bytes: Uint8Array;
  index: number;
  changes: Change[];
  scale: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);
  useLayoutEffect(() => {
    const task = requestAnimationFrame(() => {
      const el = canvas.current;
      if (!el) return;
      try {
        const page = engine.render(
          bytes,
          index,
          changes,
          scale * Math.min(2, window.devicePixelRatio),
        );
        el.width = page.pixelWidth;
        el.height = page.pixelHeight;
        el.getContext("2d")!.putImageData(
          new ImageData(page.pixels, page.pixelWidth, page.pixelHeight),
          0,
          0,
        );
        setError(false);
      } catch {
        setError(true);
      }
    });
    return () => cancelAnimationFrame(task);
  }, [engine, bytes, index, changes, scale]);
  return (
    <>
      <canvas ref={canvas} />
      {error && <span>Page unavailable</span>}
    </>
  );
}

export function PageStack({
  engine,
  bytes,
  edits,
  sizes,
  scale,
  index,
  jump,
  viewport,
  activate,
  children,
}: Props) {
  const layout = useMemo(() => {
    let top = 0,
      wide = 0;
    const pages = sizes.map((size) => {
      const width = size.width * scale,
        height = size.height * scale;
      const frame = { top, width, height };
      wide = Math.max(wide, width);
      top += height + 20;
      return frame;
    });
    return { wide, height: top - 20, pages };
  }, [sizes, scale]);
  const { pages } = layout;
  const [range, setRange] = useState([0, 0]);
  const handler = useRef(activate);
  handler.current = activate;
  const current = useRef(index);
  current.current = index;
  const previous = useRef<
    { jump: number; scale: number; top: number } | undefined
  >(undefined);
  const track = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const parent = viewport.current ?? track.current?.parentElement;
    if (!parent) return;
    const el = parent;
    const anchor = track.current!;
    const i = current.current;
    if (!pages[i]) return;
    const last = previous.current;
    if (!last || jump !== last.jump) el.scrollTo(0, pages[i].top);
    else if (last.scale !== scale) {
      const offset = (el.scrollTop - last.top) / last.scale;
      el.scrollTop = pages[i].top + offset * scale;
    }
    const initialScroll = el.scrollTop;
    previous.current = { jump, scale, top: pages[i].top };
    function locate(y: number) {
      let low = 0,
        high = pages.length - 1;
      while (low < high) {
        const mid = (low + high + 1) >> 1;
        if (pages[mid].top <= y + 10) low = mid;
        else high = mid - 1;
      }
      return low;
    }
    let ignore = initialScroll;
    function update() {
      const top = el.scrollTop - anchor.offsetTop;
      const bottom = top + el.clientHeight;
      const first = locate(top - 180),
        last = locate(bottom + 180);
      setRange((old) =>
        old[0] === first && old[1] === last ? old : [first, last],
      );
      if (el.scrollTop === ignore) return;
      ignore = el.scrollTop;
      const next = locate((top + bottom) / 2);
      if (next !== current.current && handler.current(next)) {
        previous.current = { jump, scale, top: pages[next].top };
      }
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [layout, jump, viewport]);
  useLayoutEffect(() => {
    if (previous.current && pages[index])
      previous.current.top = pages[index].top;
  }, [index, pages]);
  const active = pages[index];
  if (!active) return children;
  return (
    <div
      className="ipe-stack"
      ref={track}
      style={{ height: layout.height, width: layout.wide }}
    >
      <div
        className="ipe-page-slot"
        data-page={index + 1}
        aria-label={`Page ${index + 1}`}
        style={active}
      >
        {children}
      </div>
      {pages.slice(range[0], range[1] + 1).map((frame, offset) => {
        const i = range[0] + offset;
        if (i === index) return null;
        return (
          <div
            key={i}
            className="ipe-page-slot ipe-neighbor"
            data-page={i + 1}
            aria-label={`Page ${i + 1}`}
            style={frame}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              const { clientX, clientY } = event;
              let activated = false;
              flushSync(() => {
                activated = activate(i);
              });
              if (!activated) return;
              // Forward this same pointer to the freshly mounted editing layer so the
              // first click on a neighboring page can start typing or drawing.
              const target = document.elementFromPoint(clientX, clientY);
              if (target?.closest(".ipe-paper") && anchorContains(target)) {
                target.dispatchEvent(
                  new PointerEvent("pointerdown", event.nativeEvent),
                );
                if (target instanceof HTMLTextAreaElement)
                  target.focus({ preventScroll: true });
              }
              function anchorContains(el: Element) {
                return track.current?.contains(el);
              }
            }}
          >
            <Tile
              engine={engine}
              bytes={bytes}
              index={i}
              changes={edits[i] ?? empty}
              scale={scale}
            />
          </div>
        );
      })}
    </div>
  );
}

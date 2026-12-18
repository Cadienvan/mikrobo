import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ArrowDownIcon } from "lucide-react";
import { groupRuns } from "@client/chains.js";
import { FIRST_ROWS, MORE_ROWS, firstShownRow, nearestMark, placeMarks, startToReach, userMarks, type PlacedMark } from "@client/scrubber.js";
import type { TimelineItem } from "@client/session-state.js";
import { cn } from "@/lib/utils";
import { TimelineRows } from "./timeline";

const LABEL_GAP = 40; // px between two labels on the rail
const RAIL_PAD = 12; // px kept free at the top and bottom of the rail
const SHOW_AFTER_SCROLL_MS = 1200;

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

type Props = {
  scroller: RefObject<HTMLDivElement | null>;
  atBottom: boolean;
  onJumpToBottom: () => void;
  items: TimelineItem[];
  partial?: string;
  reasoning?: string;
  thinking: boolean;
  thinkingSince?: string | null;
  empty: React.ReactNode;
};

// The main conversation: only the newest rows are on the page, older ones arrive while scrolling up.
// Along the right edge, the user's messages: hovering near it or scrolling shows their first words, a click goes there.
export function ChatView({ scroller, atBottom, onJumpToBottom, items, partial, reasoning, thinking, thinkingSince, empty }: Props) {
  const rows = useMemo(() => groupRuns(items), [items]);
  // The first row on the page: set when the conversation arrives, moved up while scrolling up or going to a message.
  const [start, setStart] = useState<number | null>(null);
  const from = Math.min(start ?? firstShownRow(rows.length, FIRST_ROWS), rows.length);
  const seen = useRef(0);
  const sentinel = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const jump = useRef<number | null>(null);

  // A conversation that gets shorter is another one (a session opened in the tab): it starts again from its newest rows.
  useEffect(() => {
    if (rows.length < seen.current) setStart(null);
    else if (start === null && rows.length) setStart(firstShownRow(rows.length, FIRST_ROWS));
    seen.current = rows.length;
  }, [rows.length, start]);

  const moveTo = (next: number, target: number | null) => {
    const el = scroller.current;
    if (el && target === null) anchor.current = { height: el.scrollHeight, top: el.scrollTop };
    jump.current = target;
    setStart(next);
  };

  // Older rows go in above what is on screen: the view stays where it was, unless it is going to a message.
  useLayoutEffect(() => {
    const el = scroller.current;
    const saved = anchor.current;
    anchor.current = null;
    if (!el) return;
    if (jump.current !== null) {
      const target = el.querySelector<HTMLElement>(`[data-row="${jump.current}"]`);
      jump.current = null;
      target?.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
    } else if (saved) {
      el.scrollTop = saved.top + (el.scrollHeight - saved.height);
    }
  }, [from, scroller]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !from) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) moveTo(Math.max(0, from - MORE_ROWS), null);
      },
      { root: scroller.current, rootMargin: "400px 0px 0px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, scroller]);

  const goTo = (row: number) => {
    const next = startToReach(row, from);
    if (next !== from) return moveTo(next, row);
    scroller.current?.querySelector<HTMLElement>(`[data-row="${row}"]`)?.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} className="absolute inset-0 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-7 pb-3 lg:px-6">
          {from > 0 && (
            <div ref={sentinel} className="text-center text-xs text-muted-foreground">
              {from} earlier {from === 1 ? "block" : "blocks"} · scroll up to load them
            </div>
          )}
          {empty}
          <TimelineRows rows={rows} from={from} partial={partial} reasoning={reasoning} thinking={thinking} thinkingSince={thinkingSince} />
        </div>
      </div>
      <Scrubber scroller={scroller} rows={rows} onGo={goTo} />
      {!atBottom && (
        <button
          type="button"
          onClick={onJumpToBottom}
          className="absolute bottom-3 left-1/2 flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full border bg-card px-3 text-xs font-medium text-muted-foreground shadow-sm hover:text-foreground"
        >
          <ArrowDownIcon className="size-3.5" />
          Jump to bottom
        </button>
      )}
    </div>
  );
}

function Scrubber({ scroller, rows, onGo }: { scroller: RefObject<HTMLDivElement | null>; rows: ReturnType<typeof groupRuns>; onGo: (row: number) => void }) {
  const marks = useMemo(() => userMarks(rows), [rows]);
  const rail = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [hover, setHover] = useState<PlacedMark | null>(null);
  const [scrolling, setScrolling] = useState(false);

  useLayoutEffect(() => {
    const el = rail.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    setHeight(el.clientHeight);
    return () => observer.disconnect();
  }, [marks.length > 1]);

  // Scrolling shows the rail for a moment, as hovering does.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let timer = 0;
    const onScroll = () => {
      setScrolling(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setScrolling(false), SHOW_AFTER_SCROLL_MS);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      clearTimeout(timer);
    };
  }, [scroller]);

  if (marks.length < 2) return null;
  const usable = Math.max(0, height - 2 * RAIL_PAD);
  const placed = placeMarks(marks, rows.length, usable, LABEL_GAP).map((m) => ({ ...m, top: m.top + RAIL_PAD }));
  const pointAt = (clientY: number) => {
    const box = rail.current?.getBoundingClientRect();
    return box ? nearestMark(placed, clientY - box.top) : null;
  };

  return (
    <div
      ref={rail}
      aria-label="Your messages"
      role="navigation"
      className="group/rail absolute top-0 right-4 bottom-0 hidden w-10 cursor-pointer md:block"
      onMouseMove={(e) => setHover(pointAt(e.clientY))}
      onMouseLeave={() => setHover(null)}
      onClick={(e) => {
        const mark = pointAt(e.clientY);
        if (mark) onGo(mark.row);
      }}
    >
      <div className={cn("pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-200 group-hover/rail:opacity-100 motion-reduce:transition-none", scrolling && "opacity-100")}>
        <div className="absolute top-3 right-1.5 bottom-3 w-px bg-border" />
        {placed.map((m) => (
          <div key={m.id} className="absolute right-0 flex items-center gap-2" style={{ top: m.top, transform: "translateY(-50%)" }}>
            {m.labelled && hover?.id !== m.id && (
              <span className="max-w-[24ch] truncate rounded-full bg-muted/90 px-2 py-0.5 text-[11px] text-muted-foreground shadow-xs">{m.label}</span>
            )}
            <span className={cn("mr-[3px] size-1.5 rounded-full bg-muted-foreground/60", hover?.id === m.id && "bg-foreground")} />
          </div>
        ))}
        {hover && (
          <div className="absolute right-4 z-10 max-w-[40ch] rounded-full bg-foreground px-2.5 py-1 text-xs text-background shadow-md" style={{ top: hover.top, transform: "translateY(-50%)" }} title={hover.text}>
            <span className="block truncate">{hover.label}</span>
          </div>
        )}
      </div>
      {/* Keyboard and screen readers: the same messages as a list of links. */}
      <ul className="sr-only">
        {marks.map((m) => (
          <li key={m.id}>
            <button type="button" onClick={() => onGo(m.row)}>{m.label}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

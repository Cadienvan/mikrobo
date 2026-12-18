import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDownIcon, ChevronRightIcon, ListChecksIcon, Loader2Icon, ShieldCheckIcon, ShieldXIcon, TriangleAlertIcon } from "lucide-react";
import { formatDuration, groupRuns, type Chain, type Run } from "@client/chains.js";
import { describeTool } from "@client/tools.js";
import type { TimelineItem } from "@client/session-state.js";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { CopyButton } from "./copy-button";
import { Markdown } from "./markdown";
import { Reasoning } from "./reasoning";
import { ToolCard } from "./tool-card";

const ANSWER_VIA: Record<string, string> = { recommended: " · recommended", auto: " · recommended, automatic" };

function MessageNote({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border border-dashed">
      <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronRightIcon className={cn("size-3.5 transition-transform", open && "rotate-90")} aria-hidden />
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent className="px-3 pb-3">
        <Markdown text={text} />
      </CollapsibleContent>
    </Collapsible>
  );
}

function UserBubble({ text, author }: { text: string; author?: string }) {
  return (
    <div className="group flex flex-col items-end gap-1 self-end">
      {author && <div className="text-xs text-muted-foreground">{author}</div>}
      <div className="flex items-start gap-1">
        <CopyButton text={() => text} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100" />
        <div className="max-w-[min(80ch,85%)] rounded-2xl bg-muted px-3.5 py-2 whitespace-pre-wrap">{text}</div>
      </div>
    </div>
  );
}

function AssistantText({ text, muted = false, author }: { text: string; muted?: boolean; author?: string }) {
  return (
    <div className="group relative flex flex-col gap-1">
      {author && <div className="text-xs text-muted-foreground">{author}</div>}
      <Markdown text={text} className={cn(muted && "text-muted-foreground")} />
      <CopyButton text={() => text} className="-ml-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100" />
    </div>
  );
}

export const ItemView = memo(function ItemView({ item }: { item: TimelineItem }) {
  switch (item.kind) {
    case "message":
      if (item.role === "user") return <UserBubble text={item.text} />;
      return <AssistantText text={item.text} muted={item.role === "command"} />;
    case "tool":
      return <ToolCard item={item} />;
    case "note": {
      const Icon = item.tone === "approved" ? ShieldCheckIcon : item.tone === "denied" ? ShieldXIcon : TriangleAlertIcon;
      return (
        <p className="m-0 flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Icon className={cn("size-3.5", item.tone === "approved" && "text-success", item.tone === "denied" && "text-destructive")} aria-hidden /> {item.text}
        </p>
      );
    }
    case "message-note":
      return <MessageNote label={item.label} text={item.text} />;
    case "answer":
      return (
        <>
          <AssistantText text={item.question} author={`${item.agent} asked`} />
          <UserBubble text={item.text} author={`Answer to ${item.agent}${ANSWER_VIA[item.via ?? ""] ?? ""}`} />
        </>
      );
    case "reasoning":
      return <Reasoning text={item.text} seconds={item.seconds} />;
  }
});

type Live = { reasoning: string; since?: string | null };

function LiveReasoning({ live }: { live: Live }) {
  return <Reasoning text={live.reasoning} seconds={null} since={live.since} live />;
}

function ChainView({ chain, live, fresh }: { chain: Chain; live: Live | null; fresh: boolean }) {
  const [open, setOpen] = useState(chain.failed);
  useEffect(() => {
    if (chain.failed) setOpen(true);
  }, [chain.failed]);
  const last = chain.tools[chain.tools.length - 1];
  return (
    <div className={cn("flex flex-col gap-2", fresh && "animate-in fade-in-0 duration-300")}>
      <Collapsible open={open} onOpenChange={setOpen} className="overflow-hidden rounded-xl border bg-card">
        <CollapsibleTrigger className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-accent/50">
          <ListChecksIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="font-medium">{chain.tools.length} tool calls</span>
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{last.args ? describeTool(last.name, last.args) : last.raw}</span>
          {chain.running ? <Loader2Icon className="size-4 animate-spin text-working" aria-label="Running" /> : chain.failed ? <Badge variant="destructive">error</Badge> : <Badge variant="success">✓</Badge>}
          <ChevronDownIcon className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-3 border-t px-3 py-3">
          {chain.items.map((item) => <ItemView key={item.id} item={item} />)}
        </CollapsibleContent>
      </Collapsible>
      {/* Always under the card: the thinking while it works, then in the same place the time it took. */}
      {live ? (
        <LiveReasoning live={live} />
      ) : (
        <p className="m-0 pl-5 font-mono text-xs text-muted-foreground">
          {chain.running ? "so far" : "total"} · {formatDuration(chain.ms)}
        </p>
      )}
    </div>
  );
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// When what is inside changes shape (a few calls folding into a card), the height slides instead of jumping.
function SmoothHeight({ shape, children }: { shape: unknown; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const height = useRef(0); // the last height seen, kept up to date without rendering
  const first = useRef(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => (height.current = el.offsetHeight));
    observer.observe(el);
    height.current = el.offsetHeight;
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (first.current) {
      first.current = false;
      return;
    }
    const from = height.current;
    const to = el.offsetHeight;
    height.current = to;
    if (!from || from === to || reducedMotion() || !el.animate) return;
    el.style.overflow = "hidden";
    const animation = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 250, easing: "cubic-bezier(0.2, 0, 0, 1)" });
    const done = () => (el.style.overflow = "");
    animation.onfinish = done;
    animation.oncancel = done;
  }, [shape]);
  return (
    <div ref={ref} className="flex flex-col gap-[inherit]">
      {children}
    </div>
  );
}

function RunView({ run, live }: { run: Run; live: Live | null }) {
  const grouped = run.chain !== null;
  const startedGrouped = useRef(grouped); // a chain already there when the page opens does not fade in
  return (
    <SmoothHeight shape={grouped}>
      {run.chain ? (
        <ChainView chain={run.chain} live={live} fresh={!startedGrouped.current} />
      ) : (
        <div className="flex flex-col gap-[inherit]">
          {run.items.map((item) => <ItemView key={item.id} item={item} />)}
          {live && <LiveReasoning live={live} />}
        </div>
      )}
    </SmoothHeight>
  );
}

type LiveProps = { partial?: string; reasoning?: string; thinking: boolean; thinkingSince?: string | null };
type RowsProps = LiveProps & { rows: (TimelineItem | Run)[]; from: number };

export function Timeline({ items, ...live }: LiveProps & { items: TimelineItem[] }) {
  const rows = useMemo(() => groupRuns(items), [items]);
  return <TimelineRows rows={rows} from={0} {...live} />;
}

// Only the rows from "from" on are on the page; each carries its index, for the scrubber to find it.
export function TimelineRows({ rows, from, partial, reasoning, thinking, thinkingSince }: RowsProps) {
  const live: Live | null = thinking && !partial ? { reasoning: reasoning ?? "", since: thinkingSince } : null;
  const lastRow = rows[rows.length - 1];
  // Thinking after tool calls belongs to them: it is shown inside their block, where its result will go.
  const liveInRun = live !== null && lastRow?.kind === "run";
  return (
    <>
      {rows.slice(from).map((row, k) => (
        <div key={row.kind === "run" ? `run-${row.id}` : row.id} data-row={from + k} className="flex flex-col gap-[inherit]">
          {row.kind === "run" ? <RunView run={row} live={liveInRun && row === lastRow ? live : null} /> : <ItemView item={row} />}
        </div>
      ))}
      {live && !liveInRun && <LiveReasoning live={live} />}
      {partial && <Markdown text={partial} />}
    </>
  );
}

export function Welcome() {
  return (
    <div className="mx-auto mt-[18vh] max-w-[46ch] text-center text-muted-foreground">
      <strong className="mb-1 block text-lg text-foreground">What are we doing?</strong>
      Write a task: MIKROBO splits it among its agents. /help lists the commands.
    </div>
  );
}

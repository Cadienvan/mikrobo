import { memo, useEffect, useMemo, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon, ListChecksIcon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { formatDuration, groupChains, type Chain } from "@client/chains.js";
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
    case "note":
      return (
        <p className="m-0 flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <TriangleAlertIcon className="size-3.5" aria-hidden /> {item.text}
        </p>
      );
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

function ChainView({ chain }: { chain: Chain }) {
  const [open, setOpen] = useState(chain.failed);
  useEffect(() => {
    if (chain.failed) setOpen(true);
  }, [chain.failed]);
  const last = chain.tools[chain.tools.length - 1];
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="overflow-hidden rounded-xl border bg-card">
      <CollapsibleTrigger className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-accent/50">
        <ListChecksIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="font-medium">{chain.tools.length} tool calls</span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{last.args ? describeTool(last.name, last.args) : last.raw}</span>
        {!chain.running && <span className="font-mono text-xs text-muted-foreground">{formatDuration(chain.ms)}</span>}
        {chain.running ? <Loader2Icon className="size-4 animate-spin text-working" aria-label="Running" /> : chain.failed ? <Badge variant="destructive">error</Badge> : <Badge variant="success">✓</Badge>}
        <ChevronDownIcon className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3 border-t px-3 py-3">
        {chain.items.map((item) => <ItemView key={item.id} item={item} />)}
      </CollapsibleContent>
    </Collapsible>
  );
}

type Props = { items: TimelineItem[]; partial?: string; reasoning?: string; thinking: boolean; thinkingSince?: string | null };

export function Timeline({ items, partial, reasoning, thinking, thinkingSince }: Props) {
  const rows = useMemo(() => groupChains(items), [items]);
  return (
    <>
      {rows.map((row) => (row.kind === "chain" ? <ChainView key={`chain-${row.id}`} chain={row} /> : <ItemView key={row.id} item={row} />))}
      {thinking && !partial && <Reasoning text={reasoning ?? ""} seconds={null} since={thinkingSince} live />}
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

import { useEffect, useMemo, useState } from "react";
import { BotIcon, ChevronDownIcon, CircleHelpIcon, FilePenIcon, FilePlusIcon, FileTextIcon, GlobeIcon, Loader2Icon, SearchIcon, SquareTerminalIcon, Trash2Icon, WrenchIcon, type LucideIcon } from "lucide-react";
import { bashExit, describeTool, toolKind, type ToolKind } from "@client/tools.js";
import { formatDuration } from "@client/chains.js";
import { editView, type EditView } from "@client/diff.js";
import type { TimelineItem } from "@client/session-state.js";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CodeBlock } from "./markdown";

const ICONS: Record<ToolKind, LucideIcon> = {
  terminal: SquareTerminalIcon, edit: FilePenIcon, write: FilePlusIcon, delete: Trash2Icon, read: FileTextIcon,
  search: SearchIcon, web: GlobeIcon, agent: BotIcon, question: CircleHelpIcon, other: WrenchIcon,
};

type ToolItem = Extract<TimelineItem, { kind: "tool" }>;

function Diff({ view }: { view: EditView }) {
  if (view.mode === "json") return <CodeBlock text={view.text} caption="Arguments" />;
  return (
    <div className="flex flex-col gap-2">
      {view.hunks.map((h, k) => (
        <pre key={k} className="overflow-x-auto rounded-lg border py-2 font-mono text-[12px] leading-[1.7]">
          {h.lines.map((l, i) => (
            <span
              key={i}
              className={cn(
                "block px-3 whitespace-pre",
                l.type === "add" && "bg-success-soft text-success",
                l.type === "remove" && "bg-destructive-soft text-destructive",
                l.type === "context" && "text-muted-foreground",
              )}
            >
              {l.type === "add" ? "+ " : l.type === "remove" ? "- " : "  "}{l.text}
            </span>
          ))}
        </pre>
      ))}
    </div>
  );
}

export function ToolCard({ item }: { item: ToolItem }) {
  const args = item.args;
  const kind = args ? toolKind(item.name) : "other";
  const Icon = ICONS[kind];
  const label = args ? describeTool(item.name, args) : item.raw.length > 120 ? `${item.raw.slice(0, 120)}…` : item.raw;
  const exit = kind === "terminal" ? bashExit(item.result?.text) : null;
  const failed = Boolean(item.result?.error) || (exit !== null && !exit.ok);
  const [open, setOpen] = useState(failed);
  useEffect(() => {
    if (failed) setOpen(true);
  }, [failed]);
  const view = useMemo(
    () => (args && (item.name === "edit_file" || item.name === "write_file") ? editView(item.name, args) : null),
    [item.name, args],
  );

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="overflow-hidden rounded-xl border bg-card">
      <CollapsibleTrigger className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-accent/50">
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
        {view?.mode === "diff" && (
          <span className="font-mono text-xs"><span className="text-success">+{view.added}</span> <span className="text-destructive">−{view.removed}</span></span>
        )}
        {item.ms !== null && <span className="font-mono text-xs text-muted-foreground">{formatDuration(item.ms)}</span>}
        {!item.result ? (
          <Loader2Icon className="size-4 animate-spin text-working" aria-label="Running" />
        ) : exit ? (
          <Badge variant={exit.ok ? "default" : "destructive"}>exit {exit.code}</Badge>
        ) : item.result.error ? (
          <Badge variant="destructive">error</Badge>
        ) : (
          <Badge variant="success">✓</Badge>
        )}
        <ChevronDownIcon className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3 border-t px-3.5 py-3">
        {!args ? (
          <CodeBlock text={item.raw} />
        ) : view ? (
          <Diff view={view} />
        ) : item.name === "bash" ? (
          <CodeBlock text={String(args.command ?? "")} caption="Command" />
        ) : Object.keys(args).length ? (
          <CodeBlock text={JSON.stringify(args, null, 2)} caption="Arguments" />
        ) : null}
        {item.result && <CodeBlock text={item.result.text} caption="Result" />}
      </CollapsibleContent>
    </Collapsible>
  );
}

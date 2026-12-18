import { useEffect, useState, type ReactNode } from "react";
import { ArchiveIcon, CalendarClockIcon, ChevronRightIcon, ChartColumnIcon, HistoryIcon, PlugIcon, ServerIcon, SlidersHorizontalIcon, SquarePenIcon, Trash2Icon, XIcon } from "lucide-react";
import { tabAttention } from "@client/attention.js";
import { PREVIOUS_DAYS, dayLabel, previousSessions } from "@client/previous.js";
import type { SessionsReply, SessionSummary, TabInfo } from "@client/protocol.js";
import { api, safeApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { AttentionIcon } from "./attention-icon";
import { IconAction } from "./icon-action";
import { SessionActionDialog, type SessionTarget } from "./dialogs/session-action-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

// The sessions of the last week that no tab shows. Read again whenever the tabs change: closing one moves it here,
// a turn that ends makes it the newest.
// Also read again after an archive or a delete (reload).
function usePrevious(tabs: TabInfo[]): [SessionSummary[], () => void] {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [round, setRound] = useState(0);
  const key = tabs.map((t) => `${t.id}:${t.session}:${t.busy}`).join(",");
  useEffect(() => {
    let live = true;
    safeApi<SessionsReply>("/api/sessions").then((r) => live && !r.error && setSessions(previousSessions(r.sessions, Date.now())));
    return () => void (live = false);
  }, [key, round]);
  return [sessions, () => setRound((n) => n + 1)];
}

function Previous({ tabs, onSwitch }: { tabs: TabInfo[]; onSwitch: (id: string) => void }) {
  const [sessions, reload] = usePrevious(tabs);
  const [open, setOpen] = useState(true);
  const [target, setTarget] = useState<SessionTarget | null>(null);
  if (!sessions.length) return null;
  const reopen = async (session: string) => {
    const r = await api<{ tab?: string }>("/api/tabs/new", { session }).catch(() => null);
    if (r?.tab) onSwitch(r.tab);
  };
  const now = Date.now();
  return (
    <>
    <SessionActionDialog target={target} onClose={() => setTarget(null)} onDone={reload} />
    <Collapsible open={open} onOpenChange={setOpen} className="flex min-h-0 flex-col gap-1">
      <CollapsibleTrigger className="flex items-center gap-1 px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground">
        <ChevronRightIcon className={cn("size-3.5 transition-transform", open && "rotate-90")} aria-hidden />
        Previous
        <span className="font-normal normal-case">· last {PREVIOUS_DAYS} days</span>
      </CollapsibleTrigger>
      <CollapsibleContent asChild>
        <ul aria-label="Previous sessions" className="-mx-1 flex max-h-[40vh] flex-col gap-0.5 overflow-y-auto px-1">
          {sessions.map((s) => (
            <li key={s.id} className="group flex items-center rounded-lg hover:bg-accent/60">
              <button
                type="button"
                onClick={() => reopen(s.id)}
                title={`Open session ${s.id} in a new tab · ${s.turns} turns`}
                className="flex min-w-0 flex-1 flex-col px-2.5 py-1.5 text-left"
              >
                <span className="truncate text-[13px]">{s.preview}</span>
                <span className="text-[11px] text-muted-foreground">{dayLabel(s.updatedAt, now)}</span>
              </button>
              <span className="flex shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [&_[data-slot=button]]:size-7">
                <IconAction label="Archive" size="icon-sm" className="text-muted-foreground" onClick={() => setTarget({ id: s.id, preview: s.preview, action: "archive" })}>
                  <ArchiveIcon className="size-3.5" />
                </IconAction>
                <IconAction label="Delete" size="icon-sm" className="mr-1 text-muted-foreground hover:text-destructive" onClick={() => setTarget({ id: s.id, preview: s.preview, action: "delete" })}>
                  <Trash2Icon className="size-3.5" />
                </IconAction>
              </span>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
    </>
  );
}

export type DialogName = "history" | "schedules" | "analytics" | "models" | "setup" | "mcp";

type Props = {
  tabs: TabInfo[];
  activeTab: string | null;
  unread: ReadonlySet<string>;
  onSwitch: (id: string) => void;
  onDialog: (name: DialogName) => void;
  extraActions?: ReactNode;
};

export function SidebarContent({ tabs, activeTab, unread, onSwitch, onDialog, extraActions }: Props) {
  const newTab = async () => {
    const r = await api<{ tab: string }>("/api/tabs/new", {}).catch(() => null);
    if (r?.tab) onSwitch(r.tab);
  };
  return (
    <nav aria-label="Sessions" className="flex h-full flex-col gap-3 p-3">
      <div className="flex items-center gap-2 px-1">
        <div className="flex size-7 items-center justify-center rounded-md bg-primary text-[13px] font-semibold text-primary-foreground">m</div>
        <span className="flex-1 font-semibold tracking-wide">mikrobo</span>
        <IconAction label="New tab" variant="outline" size="icon-sm" onClick={newTab} side="right">
          <SquarePenIcon />
        </IconAction>
      </div>

      <ul className="-mx-1 flex min-h-0 shrink-0 flex-col gap-1 overflow-y-auto px-1 py-1 max-h-[45vh]">
        {tabs.map((t) => {
          const attention = tabAttention(t, unread.has(t.id));
          const needsYou = attention.state === "needs-you";
          const active = t.id === activeTab;
          const strong = needsYou || attention.state === "unread";
          const details = `session ${t.session} · tab ${t.id} · ${t.tier ?? "custom"} · ${t.model} · effort ${t.effort ?? "default"}`;
          return (
            <li
              key={t.id}
              className={cn(
                "group flex items-center rounded-lg border border-transparent",
                active && "bg-accent",
                !active && "hover:bg-accent/60",
                needsYou && "animate-ring border-attention bg-attention-soft",
              )}
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => onSwitch(t.id)}
                    aria-current={active ? "page" : undefined}
                    className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 py-1.5 pr-1 pl-2.5 text-left"
                  >
                    <span className="flex size-5 items-center justify-center">
                      <AttentionIcon attention={attention} />
                    </span>
                    <span className={cn("truncate", strong && "font-semibold")}>{t.title || "New conversation"}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right" className="max-w-xs">
                  <div className="font-medium">{attention.label}</div>
                  <div className="opacity-80">{details}</div>
                </TooltipContent>
              </Tooltip>
              {tabs.length > 1 && (
                <IconAction
                  label="Close tab"
                  size="icon-sm"
                  className="mr-1 size-7 text-muted-foreground opacity-60 group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={() => api("/api/tabs/close", { id: t.id }).catch(() => {})}
                >
                  <XIcon className="size-3.5" />
                </IconAction>
              )}
            </li>
          );
        })}
      </ul>

      <Previous tabs={tabs} onSwitch={onSwitch} />
      <span className="flex-1" />

      {/* Seven actions in the 16rem column: slightly smaller buttons, so none overflows it. */}
      <div className="flex items-center border-t pt-3 [&_[data-slot=button]]:size-8">
        <IconAction label="Session history" onClick={() => onDialog("history")}><HistoryIcon className="size-[18px]" /></IconAction>
        <IconAction label="Schedules" onClick={() => onDialog("schedules")}><CalendarClockIcon className="size-[18px]" /></IconAction>
        <IconAction label="Analytics" onClick={() => onDialog("analytics")}><ChartColumnIcon className="size-[18px]" /></IconAction>
        <span className="flex-1" />
        {extraActions}
        <IconAction label="Providers and setup" onClick={() => onDialog("setup")}><ServerIcon className="size-[18px]" /></IconAction>
        <IconAction label="Models and effort" onClick={() => onDialog("models")}><SlidersHorizontalIcon className="size-[18px]" /></IconAction>
        <IconAction label="MCP servers" onClick={() => onDialog("mcp")}><PlugIcon className="size-[18px]" /></IconAction>
      </div>
    </nav>
  );
}

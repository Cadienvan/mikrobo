import type { ReactNode } from "react";
import { CalendarClockIcon, ChartColumnIcon, HistoryIcon, ServerIcon, SlidersHorizontalIcon, SquarePenIcon, XIcon } from "lucide-react";
import { tabAttention } from "@client/attention.js";
import type { TabInfo } from "@client/protocol.js";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { AttentionIcon } from "./attention-icon";
import { IconAction } from "./icon-action";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export type DialogName = "history" | "schedules" | "analytics" | "models" | "setup";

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

      <ul className="-mx-1 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1 py-1">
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

      <div className="flex items-center gap-1 border-t pt-3">
        <IconAction label="Session history" onClick={() => onDialog("history")}><HistoryIcon className="size-[18px]" /></IconAction>
        <IconAction label="Schedules" onClick={() => onDialog("schedules")}><CalendarClockIcon className="size-[18px]" /></IconAction>
        <IconAction label="Analytics" onClick={() => onDialog("analytics")}><ChartColumnIcon className="size-[18px]" /></IconAction>
        <span className="flex-1" />
        {extraActions}
        <IconAction label="Providers and setup" onClick={() => onDialog("setup")}><ServerIcon className="size-[18px]" /></IconAction>
        <IconAction label="Models and effort" onClick={() => onDialog("models")}><SlidersHorizontalIcon className="size-[18px]" /></IconAction>
      </div>
    </nav>
  );
}

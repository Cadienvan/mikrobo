import { useState } from "react";
import { PanelLeftIcon, WifiIcon, WifiOffIcon } from "lucide-react";
import { attentionSummary } from "@client/attention.js";
import { tildePath } from "@client/paths.js";
import type { SessionState } from "@client/session-state.js";
import { api, type StreamStatus } from "@/lib/api";
import { cn } from "@/lib/utils";
import { IconAction } from "./icon-action";
import { ModelPicker } from "./model-picker";
import { TodoProgress } from "./todo-progress";

const n = (v: number) => v.toLocaleString("en-US");

type Props = {
  state: SessionState;
  activeTab: string | null;
  status: StreamStatus;
  anyoneWaiting: boolean;
  onMenu: () => void;
  onGoToAsk: () => void;
};

export function Header({ state, activeTab, status, anyoneWaiting, onMenu, onGoToAsk }: Props) {
  const server = state.server;
  const [copied, setCopied] = useState(false);
  const tab = server?.tabs.find((t) => t.id === activeTab);
  const workspace = server?.workspace ?? "";
  const shown = tildePath(workspace, server?.home ?? "");
  const summary = server ? attentionSummary(server.pending.length, server.questions.length) : null;
  const ctx = server?.context;
  const ratio = ctx ? Math.min(ctx.used / ctx.total, 1) : 0;

  const copySession = () => {
    navigator.clipboard?.writeText(state.session ?? "");
    setCopied(true);
    setTimeout(() => setCopied(false), 900);
  };

  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-2.5 lg:px-6">
      <IconAction label={anyoneWaiting ? "Sessions (one is waiting for you)" : "Sessions"} className="relative lg:hidden" onClick={onMenu}>
        <PanelLeftIcon className="size-[18px]" />
        {anyoneWaiting && <span className="absolute top-1.5 right-1.5 size-2.5 animate-blink rounded-full bg-attention" />}
      </IconAction>
      {/* A long path loses its beginning, not the folder's name: the ellipsis goes on the left. */}
      <span className="max-w-[48ch] min-w-0 truncate text-left font-mono text-[13px] font-medium [direction:rtl]" title={`Workspace: ${workspace}`}>
        <bdi>{shown}</bdi>
      </span>
      <button type="button" onClick={copySession} title="Copy the session ID" className="hidden text-xs text-muted-foreground hover:text-foreground sm:inline">
        session <code className="font-mono">{copied ? "copied" : state.session ?? "…"}</code>
      </button>
      {summary && (
        <button
          type="button"
          onClick={onGoToAsk}
          className="flex h-7 animate-ring items-center gap-2 rounded-full bg-attention px-3 text-[12.5px] font-semibold text-attention-ink"
        >
          <span className="size-2 animate-blink rounded-full bg-attention-ink" />
          {summary}
        </button>
      )}
      {status === "offline" && <span role="status" className="text-xs text-destructive">Connection lost, retrying…</span>}
      <span className="flex-1" />
      <TodoProgress items={state.mainTodo} />
      {tab && <ModelPicker tab={tab} />}
      {ctx && (
        <div
          className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums"
          title={`${n(ctx.used)} / ${n(ctx.total)} token${ctx.estimated ? " (estimate)" : ""}\nSession total, agents included: ${n(state.totals.input)} in · ${n(state.totals.output)} out`}
        >
          <span>Context</span>
          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-border">
            <div
              className={cn("h-full transition-[width]", ratio >= 0.95 ? "bg-destructive" : ratio >= 0.8 ? "bg-destructive/60" : "bg-foreground")}
              style={{ width: `${ratio * 100}%` }}
            />
          </div>
          <span>{Math.round(ratio * 100)}%</span>
        </div>
      )}
      {server && (
        <button
          type="button"
          onClick={() => api("/api/network", { on: !server.network }).catch(() => {})}
          title="Internet access for bash and run_code (click to toggle). Does not affect web_fetch, which asks for approval per domain, nor cloud models"
          className={cn(
            "flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium",
            server.network ? "border-working text-working" : "text-muted-foreground",
          )}
        >
          {server.network ? <WifiIcon className="size-3.5" /> : <WifiOffIcon className="size-3.5" />}
          {server.network ? "Network on" : "Network off"}
        </button>
      )}
    </header>
  );
}

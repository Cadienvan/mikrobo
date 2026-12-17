import { useState } from "react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { activeAgents, finishedAgents, type AgentRecord, type SessionState } from "@client/session-state.js";
import type { OpenQuestion, PendingApproval, TodoItem } from "@client/protocol.js";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { ApprovalCard, QuestionCard } from "./asks";
import { CodeBlock } from "./markdown";
import { TierBadge } from "./model-picker";
import { TodoProgress } from "./todo-progress";
import { Timeline } from "./timeline";

const STATUS_LABELS: Record<string, string> = { running: "Working…", idle: "Waiting for main", finished: "Finished", error: "Error", killed: "Stopped" };
const tokens = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

export function TodoList({ items }: { items: TodoItem[] }) {
  if (!items.length) return null;
  const done = items.filter((i) => i.status === "done").length;
  return (
    <section className="flex flex-col gap-2">
      <div className="flex justify-between text-[13px] font-semibold">
        <span>Todo</span>
        <span className="font-mono font-normal text-muted-foreground">{done}/{items.length}</span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {items.map((item, i) => (
          <li key={i} className={cn("flex items-start gap-2 text-[13px]", item.status === "done" && "text-muted-foreground line-through", item.status === "doing" && "font-medium")}>
            <span
              aria-hidden
              className={cn(
                "mt-0.5 size-4 shrink-0 rounded-[5px] border-[1.5px]",
                item.status === "done" ? "border-foreground bg-foreground" : item.status === "doing" ? "border-working" : "border-muted-foreground",
              )}
            />
            <span className="sr-only">{item.status}: </span>
            {item.text}
          </li>
        ))}
      </ul>
    </section>
  );
}

function AgentCard({ agent, state, approvals, questions }: { agent: AgentRecord; state: SessionState; approvals: PendingApproval[]; questions: OpenQuestion[] }) {
  const [open, setOpen] = useState(false);
  const waiting = approvals.length + questions.length > 0;
  const finished = ["finished", "error", "killed"].includes(agent.status);
  const label = waiting ? "Paused, waiting for you" : agent.status === "running" && agent.thinking ? "Thinking…" : STATUS_LABELS[agent.status] ?? agent.status;
  const dot = waiting
    ? "bg-attention animate-blink"
    : agent.status === "running"
      ? "bg-working animate-blink"
      : agent.status === "finished"
        ? "bg-success"
        : agent.status === "error"
          ? "bg-destructive"
          : "bg-muted-foreground";

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn("rounded-lg border", waiting && "animate-ring border-2 border-attention bg-attention-soft")}
    >
      <CollapsibleTrigger className="flex w-full flex-col gap-1 px-3 py-2.5 text-left">
        <span className="flex w-full items-center gap-2">
          <span className={cn("size-2 shrink-0 rounded-full", dot)} aria-hidden />
          <span className="text-[13px] font-medium">{agent.id}</span>
          <span className={cn("flex-1 text-xs", waiting ? "font-semibold text-attention-foreground" : "text-muted-foreground")}>{label}</span>
          {agent.input + agent.output > 0 && <span className="font-mono text-[11px] text-muted-foreground">{tokens(agent.input + agent.output)} tok</span>}
          {open ? <ChevronDownIcon className="size-3.5 text-muted-foreground" /> : <ChevronRightIcon className="size-3.5 text-muted-foreground" />}
        </span>
        {(agent.model || agent.tier) && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <TierBadge tier={agent.tier} /> <span className="truncate">{agent.model} · effort {agent.effort ?? "default"}</span>
          </span>
        )}
        {agent.prompt && <span className="line-clamp-2 text-[12.5px] text-muted-foreground">{agent.prompt.replace(/\s+/g, " ")}</span>}
        {agent.reason && <span className="text-xs text-destructive">{agent.reason}</span>}
        {!open && <TodoProgress items={agent.todo} />}
      </CollapsibleTrigger>
      {waiting && (
        <div className="flex flex-col gap-2 px-2.5 pb-2.5">
          {approvals.map((a) => <ApprovalCard key={a.id} approval={a} compact />)}
          {questions.map((q) => <QuestionCard key={q.id} question={q} compact />)}
        </div>
      )}
      <CollapsibleContent className="flex flex-col gap-3 border-t px-3 py-3 text-[13px]">
        <TodoList items={agent.todo} />
        <CodeBlock text={agent.prompt} caption="Task" />
        {!finished && (
          <Button size="sm" variant="destructive" className="self-start" onClick={() => api("/api/agents/kill", { id: agent.id }).catch(() => {})}>
            Stop
          </Button>
        )}
        <div className="flex flex-col gap-3">
          <Timeline items={agent.log} partial={state.partials[agent.id]} reasoning={state.reasoningPartials[agent.id]} thinking={agent.thinking} thinkingSince={agent.thinkingSince} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function ActivityAside({ state }: { state: SessionState }) {
  const approvals = state.server?.pending ?? [];
  const questions = state.server?.questions ?? [];
  const active = activeAgents(state);
  const done = finishedAgents(state);
  const card = (a: AgentRecord) => (
    <AgentCard key={a.id} agent={a} state={state} approvals={approvals.filter((p) => p.agent === a.id)} questions={questions.filter((q) => q.agent === a.id)} />
  );
  return (
    <aside aria-label="Activity" className="flex flex-col gap-6 overflow-y-auto border-t bg-card p-4 lg:w-80 lg:shrink-0 lg:border-t-0 lg:border-l">
      <TodoList items={state.mainTodo} />
      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-[13px] font-semibold">Sub-agents</h2>
        {active.length ? active.map(card) : <p className="m-0 text-[13px] text-muted-foreground">No active agents</p>}
      </section>
      {done.length > 0 && (
        <Collapsible className="flex flex-col gap-2">
          <CollapsibleTrigger className="flex items-center gap-1.5 text-left text-[13px] font-semibold">
            <ChevronRightIcon className="size-3.5 transition-transform [[data-state=open]>&]:rotate-90" />
            Completed ({done.length})
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-2">{done.map(card)}</CollapsibleContent>
        </Collapsible>
      )}
    </aside>
  );
}

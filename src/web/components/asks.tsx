import { useState } from "react";
import { MessageCircleQuestionIcon, ShieldAlertIcon } from "lucide-react";
import type { OpenQuestion, PendingApproval } from "@client/protocol.js";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CodeBlock, Markdown } from "./markdown";

export const askId = (kind: "approval" | "question", id: number) => `ask-${kind}-${id}`;

export function goToAsk(agent?: string) {
  const selector = agent ? `[data-ask-agent="${CSS.escape(agent)}"]` : "[data-ask-agent]";
  const box = document.querySelector<HTMLElement>(`#asks ${selector}`) ?? document.querySelector<HTMLElement>(selector);
  if (!box) return;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  box.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  if (!still) box.animate?.([{ transform: "scale(1)" }, { transform: "scale(1.015)" }, { transform: "scale(1)" }], { duration: 450 });
  box.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
}

function Frame({ kind, agent, id, title, compact, children }: { kind: "approval" | "question"; agent: string; id: number; title: string; compact?: boolean; children: React.ReactNode }) {
  const Icon = kind === "approval" ? ShieldAlertIcon : MessageCircleQuestionIcon;
  return (
    <section
      id={compact ? undefined : askId(kind, id)}
      data-ask-agent={agent}
      aria-label={title}
      className={cn("animate-ring overflow-hidden rounded-xl border-2 border-attention bg-attention-soft", compact && "rounded-lg")}
    >
      <div className={cn("flex items-center gap-2 bg-attention px-3.5 py-2 text-[13px] font-semibold text-attention-ink", compact && "px-2.5 py-1.5 text-xs")}>
        <Icon className="size-4 shrink-0" aria-hidden />
        {title}
      </div>
      <div className={cn("flex flex-col gap-2.5 p-3.5", compact && "gap-2 p-2.5 text-[13px]")}>{children}</div>
    </section>
  );
}

export function ApprovalCard({ approval, compact }: { approval: PendingApproval; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const answer = (value: "yes" | "no" | "always") => {
    setBusy(true);
    api("/api/approve", { id: approval.id, answer: value }).catch(() => setBusy(false));
  };
  const size = compact ? "sm" : "default";
  return (
    <Frame kind="approval" agent={approval.agent} id={approval.id} compact={compact} title={`Your approval is needed · ${approval.agent} is paused`}>
      <div className="font-medium">{approval.agent} asks to {approval.title}</div>
      {approval.detail && <CodeBlock text={approval.detail} />}
      <div className="flex flex-wrap gap-2">
        <Button size={size} disabled={busy} onClick={() => answer("yes")}>Allow</Button>
        {approval.allowAlways && <Button size={size} variant="outline" disabled={busy} onClick={() => answer("always")}>Allow always (this session)</Button>}
        <Button size={size} variant="destructive" disabled={busy} onClick={() => answer("no")}>Deny</Button>
      </div>
    </Frame>
  );
}

export function QuestionCard({ question: q, compact }: { question: OpenQuestion; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const reply = (body: Record<string, unknown>) => {
    setBusy(true);
    api("/api/answer", { ids: [q.id], ...body }).catch(() => setBusy(false));
  };
  const size = compact ? "sm" : "default";
  return (
    <Frame kind="question" agent={q.agent} id={q.id} compact={compact} title={`${q.agent} is asking you · paused`}>
      <Markdown text={q.text} />
      <div className="flex flex-wrap gap-2">
        <Button size={size} disabled={busy} onClick={() => reply({ recommended: true })}>
          {q.recommended} <span className="text-[11px] font-normal opacity-70">recommended</span>
        </Button>
        {q.options.map((option) => (
          <Button key={option} size={size} variant="outline" disabled={busy} onClick={() => reply({ text: option })}>{option}</Button>
        ))}
      </div>
      {q.reason && <div className="text-[13px] text-muted-foreground">Why: {q.reason}</div>}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          reply(text.trim() ? { text } : { recommended: true });
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={`Answer to ${q.agent}`}
          placeholder="Type another answer, or Enter for the recommended one"
          className="h-9 min-w-0 flex-1 rounded-md border bg-card px-3 text-sm"
        />
        <Button size={size} variant="outline" type="submit" disabled={busy}>Answer</Button>
      </form>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <button
          type="button"
          disabled={busy}
          title={`Accept this and the next questions from ${q.agent} in this turn. Approvals still ask.`}
          onClick={() => reply({ recommended: true, restOfTurn: true })}
          className="underline underline-offset-2 hover:text-foreground"
        >
          Use recommended answers until end of turn
        </button>
        {q.agent === "main" && !compact && <span>You can also answer from the field below.</span>}
      </div>
    </Frame>
  );
}

export function Asks({ approvals, questions }: { approvals: PendingApproval[]; questions: OpenQuestion[] }) {
  if (!approvals.length && !questions.length) return null;
  return (
    <div id="asks" className="flex flex-col gap-3">
      {questions.length >= 2 && (
        <Button
          variant="outline"
          className="self-start border-attention text-attention-foreground"
          onClick={() => api("/api/answer", { ids: questions.map((q) => q.id), recommended: true }).catch(() => {})}
        >
          Accept all recommended ({questions.length})
        </Button>
      )}
      {approvals.map((a) => <ApprovalCard key={`a${a.id}`} approval={a} />)}
      {questions.map((q) => <QuestionCard key={`q${q.id}`} question={q} />)}
    </div>
  );
}

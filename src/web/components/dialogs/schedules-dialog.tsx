import { useEffect, useRef, useState } from "react";
import type { Schedule, ScheduleOutcome, ScheduleRun } from "@client/protocol.js";
import { safeApi } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CodeBlock, Markdown } from "../markdown";

const OUTCOMES: Record<ScheduleOutcome, string> = { ok: "ok", error: "error", stopped: "stopped", limit: "step limit", running: "running" };
const when = (at: number) => new Date(at).toLocaleString("en-US", { dateStyle: "short", timeStyle: "medium" });
const clip = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ");
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

type Ctx = { call: <T>(path: string, body?: unknown) => Promise<(T & { error?: string }) | null>; change: (body: Record<string, unknown>) => void; openSession: (session: string) => void };

function RunRow({ run, ctx }: { run: ScheduleRun; ctx: Ctx }) {
  const [shown, setShown] = useState(false);
  const seconds = run.endedAt ? Math.round((run.endedAt - run.startedAt) / 1000) : null;
  return (
    <div className="flex flex-col gap-1 border-t pt-2 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <strong>#{run.n}</strong>
        <span className="text-muted-foreground">{when(run.startedAt)}</span>
        <span>{OUTCOMES[run.outcome]}{seconds === null ? "" : ` · ${seconds}s`}</span>
        {run.session && <Button size="sm" variant="outline" onClick={() => ctx.openSession(run.session!)}>Open session</Button>}
      </div>
      {run.text && (
        <details onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setShown(true)}>
          <summary className="cursor-pointer text-muted-foreground">{clip(run.text, 90)}</summary>
          {shown && <Markdown text={run.text} className="mt-2" />}
        </details>
      )}
    </div>
  );
}

function ScheduleRow({ s, ctx }: { s: Schedule; ctx: Ctx }) {
  const [cadence, setCadence] = useState(s.cadence);
  const [runs, setRuns] = useState<ScheduleRun[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const meta = [
    s.nextRunAt ? `Next: ${when(s.nextRunAt)}` : "",
    s.lastRun ? `Last: ${when(s.lastRun.at)}, ${OUTCOMES[s.lastRun.outcome]}` : "",
    s.here ? "" : `Runs only in ${s.workspace}`,
  ].filter(Boolean);
  const toggleRuns = async () => {
    if (runs) return setRuns(null);
    const res = await ctx.call<{ runs: ScheduleRun[] }>(`/api/schedules/runs?id=${encodeURIComponent(s.id)}`);
    if (res) setRuns(res.runs);
  };
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <code className="font-mono text-[13px]">{s.id}</code>
        <Badge variant={s.running ? "default" : s.status === "active" ? "success" : "outline"}>{s.status}{s.running ? ", running" : ""}</Badge>
        {s.autoDestroy && <Badge variant="outline">auto-destroy</Badge>}
        {s.reuseTab && <Badge variant="outline">reuse-tab</Badge>}
      </div>
      {meta.length > 0 && <div className="text-xs text-muted-foreground">{meta.join(" · ")}</div>}
      <details>
        <summary className="cursor-pointer text-[13px]">{clip(s.prompt, 120)}</summary>
        <CodeBlock text={s.prompt} className="mt-2" />
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ctx.change({ action: "edit", id: s.id, cadence }); }}>
          <Input value={cadence} onChange={(e) => setCadence(e.target.value)} aria-label={`Cadence of ${s.id}`} className="h-8 w-40 font-mono text-xs" />
          <Button size="sm" variant="outline" type="submit">Change cadence</Button>
        </form>
        {s.status !== "done" && (
          <Button size="sm" variant="outline" onClick={() => ctx.change({ action: s.status === "paused" ? "resume" : "pause", id: s.id })}>
            {s.status === "paused" ? "Resume" : "Pause"}
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={toggleRuns}>Runs</Button>
        <Button
          size="sm"
          variant={confirm ? "default" : "destructive"}
          className={confirm ? "bg-destructive text-white hover:bg-destructive/90" : undefined}
          onClick={() => {
            if (confirm) return ctx.change({ action: "delete", id: s.id });
            setConfirm(true);
            timer.current = window.setTimeout(() => setConfirm(false), 4000);
          }}
        >
          {confirm ? "Confirm: also deletes the runs" : "Delete"}
        </Button>
      </div>
      {runs && (runs.length ? runs.map((r) => <RunRow key={r.n} run={r} ctx={ctx} />) : <p className="m-0 text-[13px] text-muted-foreground">No runs.</p>)}
    </div>
  );
}

type Props = { open: boolean; onOpenChange: (open: boolean) => void; onSwitch: (tab: string) => void };

export function SchedulesDialog({ open, onOpenChange, onSwitch }: Props) {
  const [list, setList] = useState<Schedule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ctx: Ctx = {
    call: async <T,>(path: string, body?: unknown) => {
      const res = await safeApi<T>(path, body);
      setError(res.error ?? null);
      return res.error ? null : res;
    },
    change: async (body) => {
      const res = await ctx.call<{ schedules: Schedule[] }>("/api/schedules", body);
      if (res) setList(res.schedules);
    },
    openSession: async (session) => {
      const res = await ctx.call<{ tab: string }>("/api/tabs/new", { session });
      if (res) {
        onOpenChange(false);
        onSwitch(res.tab);
      }
    },
  };
  useEffect(() => {
    if (!open) return;
    setList(null);
    setError(null);
    ctx.call<{ schedules: Schedule[] }>("/api/schedules").then((res) => res && setList(res.schedules));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Schedules</DialogTitle>
          <DialogDescription>From chat: /schedule</DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="-mx-2 flex min-h-0 flex-col gap-3 overflow-y-auto px-2">
          {list && !list.length && (
            <p className="text-sm text-muted-foreground">No schedules. Create one from the chat, for example: /schedule 0 9 * * 1-5 Summarize yesterday's changes</p>
          )}
          {list?.map((s) => <ScheduleRow key={`${s.id}:${s.cadence}:${s.status}`} s={s} ctx={ctx} />)}
        </div>
      </DialogContent>
    </Dialog>
  );
}

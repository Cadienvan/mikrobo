import { useEffect, useState } from "react";
import type { AnalyticsReply, UsageTotals } from "@client/protocol.js";
import { safeApi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

const tokens = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const usageLine = (t: UsageTotals) => `${t.calls} calls · in ${tokens(t.input)} · out ${tokens(t.output)} · ${t.toolCalls} tool calls`;
const when = (at: number) => new Date(at).toLocaleString("en-US", { dateStyle: "short", timeStyle: "medium" });

type Props = { open: boolean; onOpenChange: (open: boolean) => void; onSwitch: (tab: string) => void };

export function AnalyticsDialog({ open, onOpenChange, onSwitch }: Props) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [report, setReport] = useState<AnalyticsReply | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async (range = { from, to }) => {
    const query = new URLSearchParams();
    if (range.from) query.set("from", range.from);
    if (range.to) query.set("to", range.to);
    const res = await safeApi<AnalyticsReply>(`/api/analytics?${query}`);
    setError(res.error ?? null);
    if (!res.error) setReport(res);
  };
  useEffect(() => {
    if (!open) return;
    setReport(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggle = async (on: boolean) => {
    const res = await safeApi("/api/analytics", { on });
    setError(res.error ?? null);
    load();
  };
  const openSession = async (session: string) => {
    const res = await safeApi<{ tab: string }>("/api/tabs/new", { session });
    if (res.error) return setError(res.error);
    onOpenChange(false);
    onSwitch(res.tab);
  };
  const top = report?.tools.slice(0, 10).map((t) => `${t.tool} ${t.count}${t.errors ? ` (${t.errors} failed)` : ""}`) ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Analytics</DialogTitle>
          <DialogDescription>From chat: /analytics. Input is summed over calls: every call resends the history. Cached tokens are not reported by Ollama.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-wrap items-end gap-2 text-[13px]" onSubmit={(e) => { e.preventDefault(); load(); }}>
          <label className="flex flex-col gap-1">From<Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8" /></label>
          <label className="flex flex-col gap-1">To<Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8" /></label>
          <Button size="sm" type="submit">Apply</Button>
          <Button size="sm" variant="outline" type="button" onClick={() => { setFrom(""); setTo(""); load({ from: "", to: "" }); }}>Clear</Button>
          <label className="ml-auto flex items-center gap-2">
            <Checkbox checked={report?.enabled ?? false} onCheckedChange={(v) => toggle(v === true)} /> Collect
          </label>
        </form>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="-mx-2 flex min-h-0 flex-col gap-2 overflow-y-auto px-2 text-[13px]">
          {report && !report.folders.length && <p className="text-muted-foreground">No data for this period.</p>}
          {report && report.folders.length > 0 && (
            <>
              <div className="font-medium">{usageLine(report.totals)}{top.length ? ` · Top tools: ${top.join(" · ")}` : ""}</div>
              {report.folders.map((f) => (
                <details key={f.workspace} className="rounded-lg border p-2.5">
                  <summary className="cursor-pointer font-mono">{f.workspace}</summary>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {f.sessions.length} sessions · {usageLine(f)}{f.here ? "" : " · run MIKROBO in this folder to open its sessions"}
                  </div>
                  <div className="mt-2 flex flex-col gap-1.5">
                    {f.sessions.map((s) => (
                      <div key={s.session} className="flex flex-wrap items-center gap-2 border-t pt-1.5">
                        <code className="font-mono">{s.session}</code>
                        <span className="flex-1 text-xs text-muted-foreground">{when(s.lastAt)} · {usageLine(s)}{s.models.length ? ` · ${s.models.join(", ")}` : ""}</span>
                        {f.here && <Button size="sm" variant="outline" onClick={() => openSession(s.session)}>Open session</Button>}
                      </div>
                    ))}
                  </div>
                </details>
              ))}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

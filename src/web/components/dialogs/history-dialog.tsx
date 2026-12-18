import { useEffect, useState } from "react";
import type { SessionsReply } from "@client/protocol.js";
import { api, getTab, safeApi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ArchiveIcon, Trash2Icon } from "lucide-react";
import { IconAction } from "../icon-action";
import { SessionActionDialog, type SessionTarget } from "./session-action-dialog";

type Props = { open: boolean; onOpenChange: (open: boolean) => void; onSwitch: (tab: string) => void };

export function HistoryDialog({ open, onOpenChange, onSwitch }: Props) {
  const [data, setData] = useState<(SessionsReply & { error?: string }) | null>(null);
  const [target, setTarget] = useState<SessionTarget | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!open) return;
    safeApi<SessionsReply>("/api/sessions").then(setData);
  }, [open, round]);
  useEffect(() => {
    if (!open) setData(null);
  }, [open]);

  const send = (text: string) => api("/api/input", { text }).catch(() => {});
  const close = () => onOpenChange(false);

  return (
    <>
    <SessionActionDialog target={target} onClose={() => setTarget(null)} onDone={() => setRound((n) => n + 1)} />
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Previous sessions</DialogTitle>
          <DialogDescription>Opening one replaces the session in this tab. From chat: /session</DialogDescription>
        </DialogHeader>
        {data?.error && <p className="text-sm text-destructive">{data.error}</p>}
        <div className="-mx-2 flex min-h-0 flex-col gap-1 overflow-y-auto px-2">
          {data && !data.error && !data.sessions.length && <p className="text-sm text-muted-foreground">No previous sessions.</p>}
          {data?.sessions?.map((s) => (
            <div key={s.id} className="group flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                close();
                if (s.openIn && s.openIn !== getTab()) onSwitch(s.openIn);
                else if (s.id !== data.current) send(`/session ${s.id}`);
              }}
              className={cn("flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg border px-3 py-2 text-left text-[13px] hover:bg-accent", s.id === data.current && "border-primary")}
            >
              <span className="flex gap-2">
                <code className="font-mono">{s.id}</code>
                <span className="text-muted-foreground">{new Date(s.startedAt).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" })}</span>
              </span>
              <span className="text-muted-foreground">{s.turns} turns · {s.preview}{s.openIn ? ` (tab ${s.openIn})` : ""}</span>
            </button>
            {/* A session a tab shows is in use: close the tab to archive or delete it. */}
            {!s.openIn && (
              <>
                <IconAction label="Archive" size="icon-sm" className="text-muted-foreground" onClick={() => setTarget({ id: s.id, preview: s.preview, action: "archive" })}>
                  <ArchiveIcon className="size-4" />
                </IconAction>
                <IconAction label="Delete" size="icon-sm" className="text-muted-foreground hover:text-destructive" onClick={() => setTarget({ id: s.id, preview: s.preview, action: "delete" })}>
                  <Trash2Icon className="size-4" />
                </IconAction>
              </>
            )}
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <Button variant="outline" onClick={() => { close(); send("/session new"); }}>New session</Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}

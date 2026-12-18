import { useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type SessionAction = "archive" | "delete";
export type SessionTarget = { id: string; preview: string; action: SessionAction };

const COPY: Record<SessionAction, { title: string; body: string; confirm: string }> = {
  archive: {
    title: "Archive this conversation?",
    body: "It disappears from the sidebar and from the session history. Its transcript is kept: /session <id> still opens it.",
    confirm: "Archive",
  },
  delete: {
    title: "Delete this conversation?",
    body: "Its transcript and its usage in Analytics are deleted for good. This cannot be undone.",
    confirm: "Delete",
  },
};

// Asks before archiving or deleting a previous session, then calls the server and reports back with onDone.
export function SessionActionDialog({ target, onClose, onDone }: { target: SessionTarget | null; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = target ? COPY[target.action] : null;
  const run = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    const r = await api<{ ok?: boolean; error?: string }>(`/api/sessions/${target.action}`, { id: target.id }).catch(() => ({ ok: false, error: "server unreachable" }));
    setBusy(false);
    if (r.ok) {
      onDone();
      onClose();
    } else setError(r.error ?? "session not found");
  };
  return (
    <Dialog open={target !== null} onOpenChange={(open) => { if (!open) { setError(null); onClose(); } }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{copy?.title}</DialogTitle>
          <DialogDescription>{copy?.body}</DialogDescription>
        </DialogHeader>
        {target && (
          <p className="truncate rounded-lg border px-3 py-2 text-[13px]">
            <code className="mr-2 font-mono text-muted-foreground">{target.id}</code>
            {target.preview}
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant={target?.action === "delete" ? "destructive" : "default"} onClick={run} disabled={busy} autoFocus>
            {copy?.confirm}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

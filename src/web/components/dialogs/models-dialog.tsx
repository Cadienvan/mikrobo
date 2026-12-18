import { useEffect, useState } from "react";
import type { ConfigReply, ModelChoice } from "@client/protocol.js";
import { safeApi } from "@/lib/api";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EffortSelect, ModelSelect } from "../model-select";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

export function ModelsDialog({ open, onOpenChange }: Props) {
  const [cfg, setCfg] = useState<ConfigReply | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!open) return;
    setNote("Changes apply immediately. Tiers apply to all tabs.");
    safeApi<ConfigReply>("/api/config").then((res) => (res.error ? setNote(`Error: ${res.error}`) : setCfg(res)));
  }, [open]);

  const rows: [string, string, ModelChoice | undefined][] = cfg
    ? [["main", "This tab", cfg.main], ["high", "Tier high", cfg.tiers.high], ["medium", "Tier medium", cfg.tiers.medium], ["low", "Tier low", cfg.tiers.low]]
    : [];
  const save = async (target: string, label: string, patch: Record<string, string>) => {
    const res = await safeApi<ConfigReply>("/api/config", { target, ...patch });
    setNote(res.error ? `Error: ${res.error}` : `Saved: ${label}`);
    if (!res.error) setCfg(res);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Models and effort</DialogTitle>
          <DialogDescription>{cfg?.warning ?? note}</DialogDescription>
        </DialogHeader>
        {cfg && (
          <table className="text-[13px]">
            <thead>
              <tr className="text-left text-muted-foreground"><th className="pb-2 font-medium" /><th className="pb-2 font-medium">Model</th><th className="pb-2 font-medium">Effort</th></tr>
            </thead>
            <tbody>
              {rows.map(([target, label, v]) => (
                <tr key={target}>
                  <td className="py-1 pr-3 font-semibold whitespace-nowrap">{label}</td>
                  <td className="py-1 pr-3"><ModelSelect cfg={cfg} value={v?.model ?? null} emptyLabel={target === "main" ? "(no model set up)" : target === "medium" ? "(not set)" : "(uses medium)"} label={`${label}: model`} onChange={(model) => save(target, label, { model })} /></td>
                  <td className="py-1"><EffortSelect value={v?.effort ?? null} label={`${label}: effort`} onChange={(effort) => save(target, label, { effort })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {cfg?.warning && note && <p className="text-xs text-muted-foreground">{note}</p>}
        <p className="text-xs text-muted-foreground">From chat: /model, /effort</p>
      </DialogContent>
    </Dialog>
  );
}

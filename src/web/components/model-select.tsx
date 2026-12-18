import type { ConfigReply } from "@client/protocol.js";
import { cn } from "@/lib/utils";

export const EFFORTS = ["default", "off", "low", "medium", "high"];

export const issueOf = (cfg: ConfigReply, name: string): string | undefined => cfg.issues[name] ?? cfg.models.find((m) => m.name === name)?.issue;

const selectClass = "h-8 max-w-full rounded-md border bg-card px-2 text-sm shadow-xs disabled:opacity-50";

export function ModelSelect({ cfg, value, emptyLabel, label, onChange }: { cfg: ConfigReply; value: string | null; emptyLabel: string; label: string; onChange: (model: string) => void }) {
  const options = cfg.models
    .map((m) => ({ value: m.name, label: m.issue ? `${m.name} (${m.issue})` : m.name, disabled: Boolean(m.issue) }))
    .sort((a, b) => Number(a.disabled) - Number(b.disabled));
  if (value && !cfg.models.some((m) => m.name === value)) {
    const unlisted = cfg.issues[value];
    options.push({ value, label: unlisted ? `${value} (${unlisted})` : value, disabled: Boolean(unlisted) });
  }
  if (!value) options.unshift({ value: "", label: emptyLabel, disabled: true });
  const issue = value ? issueOf(cfg, value) : undefined;
  return (
    <select
      aria-label={label}
      value={value ?? ""}
      title={issue ? `Needs changing: ${issue}` : undefined}
      onChange={(e) => onChange(e.target.value)}
      className={cn(selectClass, issue && "border-destructive text-destructive")}
    >
      {options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
    </select>
  );
}

export function EffortSelect({ value, label, onChange }: { value: string | null; label: string; onChange: (effort: string) => void }) {
  return (
    <select aria-label={label} value={value ?? "default"} onChange={(e) => onChange(e.target.value)} className={selectClass}>
      {EFFORTS.map((e) => <option key={e} value={e}>{e}</option>)}
    </select>
  );
}

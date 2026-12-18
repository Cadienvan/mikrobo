import { useCallback, useEffect, useState } from "react";
import { CloudIcon, HouseIcon, Trash2Icon } from "lucide-react";
import type { ConfigReply, ProviderInfo, SetupReply } from "@client/protocol.js";
import { safeApi } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { EffortSelect, ModelSelect } from "../model-select";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

const ADDRESS: Record<string, string> = {
  ollama: "http://127.0.0.1:11434",
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com",
};
const selectClass = "h-9 rounded-md border bg-card px-2 text-sm shadow-xs";

function keyLabel(p: ProviderInfo): string | null {
  if (p.key === "saved") return "key saved";
  if (p.key === "env") return `key from $${p.keyEnv}${p.keyMissing ? " (not set)" : ""}`;
  return null;
}

function ProviderRow({ p, onRemove }: { p: ProviderInfo; onRemove: () => void }) {
  const Icon = p.remote ? CloudIcon : HouseIcon;
  const key = keyLabel(p);
  return (
    <li className="flex items-start gap-2 rounded-md border bg-card px-3 py-2 text-[13px]">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label={p.remote ? "Remote" : "Local"} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold">{p.id}</span>
          <span className="text-muted-foreground">{p.type}</span>
          <span className="truncate font-mono text-xs text-muted-foreground">{p.baseUrl}</span>
        </div>
        <div className={p.error ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {p.error ?? `${p.usable} usable model${p.usable === 1 ? "" : "s"}`}
          {key && <span className={p.keyMissing ? "text-destructive" : undefined}> · {key}</span>}
        </div>
        {p.remote && <div className="text-xs text-muted-foreground">Prompts, file contents and command output are sent to this server.</div>}
      </div>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${p.id}`} onClick={onRemove}><Trash2Icon /></Button>
    </li>
  );
}

function AddProvider({ types, onAdd }: { types: string[]; onAdd: (body: Record<string, unknown>) => Promise<boolean> }) {
  const [type, setType] = useState(types[0] ?? "ollama");
  const [id, setId] = useState("");
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [keyEnv, setKeyEnv] = useState("");
  const [models, setModels] = useState("");
  const needsKey = type !== "ollama";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const added = await onAdd({
      id: id.trim() || type,
      type,
      baseUrl: url.trim() || undefined,
      apiKey: key || undefined,
      apiKeyEnv: keyEnv.trim() || undefined,
      models: models.split(",").map((m) => m.trim()).filter(Boolean),
    });
    if (added) [setId, setUrl, setKey, setKeyEnv, setModels].forEach((set) => set(""));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-md border border-dashed px-3 py-3 text-[13px]">
      <div className="font-semibold">Add a provider</div>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Provider type" value={type} onChange={(e) => setType(e.target.value)} className={selectClass}>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <Input aria-label="Provider name" value={id} onChange={(e) => setId(e.target.value)} placeholder={`name (${type})`} className="w-40" />
      </div>
      <Input aria-label="Address" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={ADDRESS[type] ?? "https://…"} />
      {needsKey && (
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="API key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="API key" className="w-52" disabled={Boolean(keyEnv)} />
          <span className="text-xs text-muted-foreground">or the variable that holds it</span>
          <Input aria-label="Environment variable of the API key" value={keyEnv} onChange={(e) => setKeyEnv(e.target.value)} placeholder="OPENAI_API_KEY" className="w-44" disabled={Boolean(key)} />
        </div>
      )}
      <Input aria-label="Models" value={models} onChange={(e) => setModels(e.target.value)} placeholder="models, comma separated (only if the server cannot list them)" />
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm">Add</Button>
        {needsKey && <span className="text-xs text-muted-foreground">A saved key stays in a file only you can read.</span>}
      </div>
    </form>
  );
}

export function SetupDialog({ open, onOpenChange }: Props) {
  const [setup, setSetup] = useState<SetupReply | null>(null);
  const [cfg, setCfg] = useState<ConfigReply | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const [s, c] = await Promise.all([safeApi<SetupReply>("/api/setup"), safeApi<ConfigReply>("/api/config")]);
    if (s.error) return setNote(`Error: ${s.error}`);
    setSetup(s);
    if (!c.error) setCfg(c);
  }, []);
  useEffect(() => {
    if (!open) return;
    setNote("");
    load();
  }, [open, load]);

  const changeProvider = async (body: Record<string, unknown>, done: string): Promise<boolean> => {
    const res = await safeApi<SetupReply>("/api/providers", body);
    if (res.error) {
      setNote(`Error: ${res.error}`);
      return false;
    }
    setNote(done);
    await load();
    return true;
  };
  const saveMedium = async (patch: Record<string, string>) => {
    const res = await safeApi<ConfigReply>("/api/config", { target: "medium", ...patch });
    if (res.error) return setNote(`Error: ${res.error}`);
    setCfg(res);
    setNote("Saved. Every tab and sub-agent starts from this model; high and low use it until you set them.");
    await load();
  };
  const medium = cfg?.tiers.medium;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{setup?.needed ? "Set up MIKROBO" : "Providers and setup"}</DialogTitle>
          <DialogDescription>
            {setup?.needed
              ? "Choose the model MIKROBO works with. Everything starts from the medium tier."
              : "Where the models come from, and the model every tab and sub-agent starts from."}
          </DialogDescription>
        </DialogHeader>

        {setup && (
          <>
            <ul className="flex flex-col gap-2">
              {setup.providers.map((p) => <ProviderRow key={p.id} p={p} onRemove={() => changeProvider({ id: p.id, remove: true }, `Removed ${p.id}.`)} />)}
              {!setup.providers.length && <li className="text-[13px] text-muted-foreground">No provider yet: add one below.</li>}
            </ul>
            {setup.needed && !setup.providers.some((p) => p.type === "ollama" && !p.error) && (
              <p className="text-xs text-muted-foreground">No local Ollama answers. Start it and reopen this window, or add another provider.</p>
            )}

            <section aria-label="Medium tier" className="flex flex-col gap-2">
              <div className="text-[13px] font-semibold">Medium tier</div>
              {cfg ? (
                <div className="flex flex-wrap items-center gap-2">
                  <ModelSelect cfg={cfg} value={medium?.model ?? null} emptyLabel={setup.suggested ? `Choose a model (${setup.suggested})` : "Choose a model"} label="Medium tier: model" onChange={(model) => saveMedium({ model })} />
                  <EffortSelect value={medium?.effort ?? null} label="Medium tier: effort" onChange={(effort) => saveMedium({ effort })} />
                </div>
              ) : null}
            </section>

            <AddProvider types={setup.types} onAdd={(body) => changeProvider(body, `Saved ${String(body.id)}.`)} />
          </>
        )}
        {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
        <p className="text-xs text-muted-foreground">From chat: /setup, /provider, /model</p>
      </DialogContent>
    </Dialog>
  );
}

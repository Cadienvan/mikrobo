import { useCallback, useEffect, useState } from "react";
import { Trash2Icon } from "lucide-react";
import type { McpReply, McpServerInfo } from "@client/protocol.js";
import { safeApi } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

const selectClass = "h-9 rounded-md border bg-card px-2 text-sm shadow-xs";
const areaClass = "w-full min-w-0 rounded-md border bg-card px-3 py-1.5 font-mono text-[12.5px] shadow-xs placeholder:text-muted-foreground";
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

function statusBadge(s: McpServerInfo) {
  if (s.status === "error") return <Badge variant="destructive">error</Badge>;
  if (s.status === "ready") return <Badge variant="success">ready{s.tools !== undefined ? ` · ${s.tools} tools` : ""}</Badge>;
  return <Badge variant="outline">{s.status}</Badge>;
}

function ServerRow({ s, onToggle, onRemove }: { s: McpServerInfo; onToggle: (on: boolean) => void; onRemove: () => void }) {
  return (
    <li className="flex items-start gap-2 rounded-md border bg-card px-3 py-2 text-[13px]">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold">{s.name}</span>
          <span className="text-xs text-muted-foreground">{s.source === "project" ? ".mikrobo/mcp.json" : "user config"}</span>
          {statusBadge(s)}
        </div>
        <div className="truncate font-mono text-xs text-muted-foreground" title={[s.command, ...s.args].join(" ")}>
          {[s.command, ...s.args].join(" ")}
        </div>
        {s.envKeys.length > 0 && <div className="text-xs text-muted-foreground">env: {s.envKeys.join(", ")}</div>}
        {s.error && <div className="text-xs text-destructive">{s.error}</div>}
      </div>
      <label className="flex shrink-0 items-center gap-1.5 text-xs" title="Its tools are offered in this tab; every call asks for your approval">
        <Checkbox checked={s.enabled} onCheckedChange={(v) => onToggle(v === true)} /> This tab
      </label>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${s.name}`} onClick={onRemove}><Trash2Icon /></Button>
    </li>
  );
}

function AddServer({ onAdd }: { onAdd: (body: Record<string, unknown>) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"user" | "project">("user");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [env, setEnv] = useState("");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const pairs = lines(env).map((line) => {
      const at = line.indexOf("=");
      return at < 0 ? [line, ""] : [line.slice(0, at).trim(), line.slice(at + 1)];
    });
    const added = await onAdd({ action: "add", name: name.trim(), scope, command: command.trim(), args: lines(args), env: Object.fromEntries(pairs) });
    if (added) [setName, setCommand, setArgs, setEnv].forEach((set) => set(""));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-md border border-dashed px-3 py-3 text-[13px]">
      <div className="font-semibold">Add a server (stdio)</div>
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Server name" value={name} onChange={(e) => setName(e.target.value)} placeholder="name" className="w-44" required />
        <select aria-label="Where to save it" value={scope} onChange={(e) => setScope(e.target.value as "user" | "project")} className={selectClass}>
          <option value="user">User config (every folder)</option>
          <option value="project">.mikrobo/mcp.json (this folder)</option>
        </select>
      </div>
      <Input aria-label="Command" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="command, e.g. npx" className="font-mono" required />
      <textarea aria-label="Arguments" value={args} onChange={(e) => setArgs(e.target.value)} rows={3} className={areaClass} placeholder={"arguments, one per line\n-y\n@modelcontextprotocol/server-filesystem"} />
      <textarea aria-label="Environment variables" value={env} onChange={(e) => setEnv(e.target.value)} rows={2} className={areaClass} placeholder="KEY=VALUE, one per line" autoComplete="off" spellCheck={false} />
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm">Add</Button>
        <span className="text-xs text-muted-foreground">It starts disabled. Env values are saved in the file, never shown again.</span>
      </div>
    </form>
  );
}

export function McpDialog({ open, onOpenChange }: Props) {
  const [reply, setReply] = useState<McpReply | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const res = await safeApi<McpReply>("/api/mcp");
    if (res.error) return setNote(`Error: ${res.error}`);
    setReply(res);
  }, []);
  useEffect(() => {
    if (!open) return;
    setNote("");
    load();
  }, [open, load]);

  const change = async (body: Record<string, unknown>, done?: string): Promise<boolean> => {
    if (body.action === "enable") setNote(`Starting ${String(body.name)}…`);
    const res = await safeApi<McpReply>("/api/mcp", body);
    if (res.error) {
      setNote(`Error: ${res.error}`);
      await load();
      return false;
    }
    setReply(res);
    setNote(done ?? res.message?.replace(/`/g, "") ?? "");
    return true;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>MCP servers</DialogTitle>
          <DialogDescription>Servers start only when enabled in a tab, and every tool call asks for your approval. A server in .mikrobo/mcp.json wins over one with the same name in the user config.</DialogDescription>
        </DialogHeader>
        {reply && (
          <>
            <ul className="flex flex-col gap-2">
              {reply.servers.map((s) => (
                <ServerRow
                  key={s.name}
                  s={s}
                  onToggle={(on) => change({ action: on ? "enable" : "disable", name: s.name }, on ? `${s.name} enabled in this tab.` : `${s.name} disabled in this tab.`)}
                  onRemove={() => change({ action: "remove", name: s.name, scope: s.source })}
                />
              ))}
              {!reply.servers.length && <li className="text-[13px] text-muted-foreground">No MCP servers yet: add one below.</li>}
            </ul>
            {reply.problems.length > 0 && (
              <ul className="flex flex-col gap-1 text-xs text-destructive">
                {reply.problems.map((p) => <li key={p}>{p}</li>)}
              </ul>
            )}
            <AddServer onAdd={(body) => change(body)} />
          </>
        )}
        {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
        <p className="text-xs text-muted-foreground">From chat: /mcp, /mcp add, /mcp remove, /mcp enable</p>
      </DialogContent>
    </Dialog>
  );
}

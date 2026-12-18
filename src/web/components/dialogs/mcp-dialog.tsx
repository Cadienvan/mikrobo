import { useCallback, useEffect, useState } from "react";
import { LogInIcon, LogOutIcon, Trash2Icon } from "lucide-react";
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
  if (s.status === "login") return <Badge variant="outline">login needed</Badge>;
  if (s.status === "ready") return <Badge variant="success">ready{s.tools !== undefined ? ` · ${s.tools} tools` : ""}</Badge>;
  return <Badge variant="outline">{s.status}</Badge>;
}

type RowProps = { s: McpServerInfo; onToggle: (on: boolean) => void; onRemove: () => void; onLogout: () => void };

function ServerRow({ s, onToggle, onRemove, onLogout }: RowProps) {
  const target = s.url ?? [s.command ?? "", ...(s.args ?? [])].join(" ");
  const secrets = s.url ? s.headerKeys ?? [] : s.envKeys ?? [];
  return (
    <li className="flex items-start gap-2 rounded-md border bg-card px-3 py-2 text-[13px]">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold">{s.name}</span>
          <span className="text-xs text-muted-foreground">{s.source === "project" ? ".mikrobo/mcp.json" : "user config"}</span>
          {statusBadge(s)}
        </div>
        <div className="truncate font-mono text-xs text-muted-foreground" title={target}>
          {target}
        </div>
        {secrets.length > 0 && <div className="text-xs text-muted-foreground">{s.url ? "headers" : "env"}: {secrets.join(", ")}</div>}
        {s.url && s.loggedIn && <div className="text-xs text-muted-foreground">Signed in: tokens are kept and renewed by MIKROBO.</div>}
        {s.status === "login" && s.authUrl && (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <Button asChild size="sm">
              <a href={s.authUrl} target="_blank" rel="noopener noreferrer"><LogInIcon /> Sign in to {s.name}</a>
            </Button>
            <span className="text-muted-foreground">Opens the server's login page. Once you are back, its tools are enabled in this tab.</span>
          </div>
        )}
        {s.error && <div className="text-xs text-destructive">{s.error}</div>}
      </div>
      <label className="flex shrink-0 items-center gap-1.5 text-xs" title="Its tools are offered in this tab; every call asks for your approval">
        <Checkbox checked={s.enabled} onCheckedChange={(v) => onToggle(v === true)} /> This tab
      </label>
      {s.url && s.loggedIn && (
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Sign out of ${s.name}`} title="Sign out: forget its tokens" onClick={onLogout}><LogOutIcon /></Button>
      )}
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${s.name}`} onClick={onRemove}><Trash2Icon /></Button>
    </li>
  );
}

// "KEY=VALUE" (env) or "Name: value" (headers), one per line.
const pairsOf = (text: string, separator: string) =>
  Object.fromEntries(
    lines(text).map((line) => {
      const at = line.indexOf(separator);
      return at < 0 ? [line, ""] : [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    }),
  );

function AddServer({ onAdd }: { onAdd: (body: Record<string, unknown>) => Promise<boolean> }) {
  const [kind, setKind] = useState<"remote" | "stdio">("remote");
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"user" | "project">("user");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [env, setEnv] = useState("");
  const [url, setUrl] = useState("");
  const [headers, setHeaders] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const common = { action: "add", name: name.trim(), scope };
    const body =
      kind === "remote"
        ? { ...common, url: url.trim(), headers: pairsOf(headers, ":"), oauth: { clientId, clientSecret } }
        : { ...common, command: command.trim(), args: lines(args), env: pairsOf(env, "=") };
    const added = await onAdd(body);
    if (added) [setName, setCommand, setArgs, setEnv, setUrl, setHeaders, setClientId, setClientSecret].forEach((set) => set(""));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-md border border-dashed px-3 py-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold">Add a server</span>
        <select aria-label="Kind of server" value={kind} onChange={(e) => setKind(e.target.value as "remote" | "stdio")} className={selectClass}>
          <option value="remote">Remote (URL, sign in from here)</option>
          <option value="stdio">Local command (stdio)</option>
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Server name" value={name} onChange={(e) => setName(e.target.value)} placeholder="name" className="w-44" required />
        <select aria-label="Where to save it" value={scope} onChange={(e) => setScope(e.target.value as "user" | "project")} className={selectClass}>
          <option value="user">User config (every folder)</option>
          <option value="project">.mikrobo/mcp.json (this folder)</option>
        </select>
      </div>
      {kind === "remote" ? (
        <>
          <Input aria-label="Server URL" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mcp.example.com/mcp" className="font-mono" type="url" required />
          <textarea aria-label="Headers" value={headers} onChange={(e) => setHeaders(e.target.value)} rows={2} className={areaClass} placeholder={"optional, for a server that takes an API key instead of a login\nAuthorization: Bearer …"} autoComplete="off" spellCheck={false} />
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Pre-registered OAuth app (only if the server asks for one)</summary>
            <div className="mt-2 flex flex-wrap gap-2">
              <Input aria-label="OAuth client id" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="client id" className="w-56 font-mono" autoComplete="off" />
              <Input aria-label="OAuth client secret" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} placeholder="client secret (optional)" className="w-56 font-mono" type="password" autoComplete="off" />
            </div>
          </details>
        </>
      ) : (
        <>
          <Input aria-label="Command" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="command, e.g. npx" className="font-mono" required />
          <textarea aria-label="Arguments" value={args} onChange={(e) => setArgs(e.target.value)} rows={3} className={areaClass} placeholder={"arguments, one per line\n-y\n@modelcontextprotocol/server-filesystem"} />
          <textarea aria-label="Environment variables" value={env} onChange={(e) => setEnv(e.target.value)} rows={2} className={areaClass} placeholder="KEY=VALUE, one per line" autoComplete="off" spellCheck={false} />
        </>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm">Add</Button>
        <span className="text-xs text-muted-foreground">
          {kind === "remote"
            ? "It starts disabled. Enable it: if it needs a login, a Sign in button appears here."
            : "It starts disabled. Env values are saved in the file, never shown again."}
        </span>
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
    // Back from the login: the note asking for it is out of date.
    if (!res.servers.some((s) => s.status === "login")) setNote((n) => (n.includes("needs a login") ? "" : n));
  }, []);
  useEffect(() => {
    if (!open) return;
    setNote("");
    load();
  }, [open, load]);

  // While a login is pending, the user is in another browser tab: look again until they are back.
  const awaitingLogin = open && Boolean(reply?.servers.some((s) => s.status === "login"));
  useEffect(() => {
    if (!awaitingLogin) return;
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [awaitingLogin, load]);

  const change = async (body: Record<string, unknown>, done?: string): Promise<boolean> => {
    if (body.action === "enable") setNote(`Starting ${String(body.name)}…`);
    const res = await safeApi<McpReply>("/api/mcp", body);
    if (res.error) {
      setNote(`Error: ${res.error}`);
      await load();
      return false;
    }
    setReply(res);
    const login = res.message?.includes("needs a login");
    setNote((login ? res.message : done ?? res.message)?.replace(/`/g, "") ?? "");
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
                  onLogout={() => change({ action: "logout", name: s.name })}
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
        <p className="text-xs text-muted-foreground">From chat: /mcp, /mcp add, /mcp remove, /mcp enable, /mcp logout</p>
      </DialogContent>
    </Dialog>
  );
}

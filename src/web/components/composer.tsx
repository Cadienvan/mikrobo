import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { routeInput } from "@client/requests.js";
import { applyMention, applySuggestion, argumentHint, matchFiles, matches, mentionToken, slashToken } from "@client/suggest.js";
import type { InputReply, OpenQuestion, Suggestion } from "@client/protocol.js";
import { api, getTab } from "@/lib/api";
import { cn } from "@/lib/utils";
import { IconAction } from "./icon-action";

const PLACEHOLDER = "Type a message, /command (/help) or @file. Enter to send, Shift+Enter for a new line";

type MenuEntry = { key: string; label: string; hint?: string; description?: string; badge?: string; value: string; complete: boolean };
const CHIPS = ["/model", "/skills", "/agents"];

// Each tab keeps its own unsent text: switching tab must never carry a draft into another conversation.
const drafts = new Map<string, string>();

type Props = {
  tab: string;
  questions: OpenQuestion[];
  busy: boolean;
  waiting: string | null;
  onGoToAsk: () => void;
  onSent: () => void;
  onNotice: (text: string, failed: boolean) => void;
};

export function Composer({ tab, questions, busy, waiting, onGoToAsk, onSent, onNotice }: Props) {
  const [text, setLocalText] = useState(() => drafts.get(tab) ?? "");
  const setText = (value: string) => {
    drafts.set(tab, value);
    setLocalText(value);
  };
  const [stopping, setStopping] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  // The "/" menu: commands and skills, read when a slash is typed, so a skill made a moment ago is there.
  // The "@" menu: the workspace's files, read when an @ is typed.
  const [caret, setCaret] = useState(0);
  const [all, setAll] = useState<Suggestion[]>([]);
  const [files, setFiles] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const nextCaret = useRef<number | null>(null);
  const token = slashToken(text, caret);
  const mention = token ? null : mentionToken(text, caret);
  const start = token?.start ?? mention?.start ?? null;
  const entries: MenuEntry[] =
    start === null || start === closedAt
      ? []
      : token
        ? matches(all, token).map((s) => ({ key: s.name, label: `/${s.name}`, hint: s.hint, description: s.description, badge: s.kind === "skill" ? "skill" : undefined, value: s.name, complete: s.name === token.query }))
        : matchFiles(files, mention!.query).map((f) => ({ key: f, label: `@${f}`, value: f, complete: f.toLowerCase() === mention!.query }));
  const open = entries.length > 0;
  // Ghost text after "/name": what its arguments look like, until the first one is typed.
  const ghost = argumentHint(text, all);
  const wantsList = Boolean(token) || text.startsWith("/");
  const wantsFiles = mention !== null;
  useEffect(() => {
    if (wantsList) api<Suggestion[]>("/api/suggestions").then((list) => Array.isArray(list) && setAll(list), () => {});
  }, [wantsList, tab]);
  useEffect(() => {
    if (wantsFiles) api<string[]>("/api/files").then((list) => Array.isArray(list) && setFiles(list), () => {});
  }, [wantsFiles, tab]);
  useEffect(() => setActive(0), [token?.query, mention?.query, start]);
  useLayoutEffect(() => {
    if (nextCaret.current === null || !field.current) return;
    field.current.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  }, [text]);
  const choose = (value: string) => {
    const next = token ? applySuggestion(text, token, caret, value) : mention ? applyMention(text, mention, caret, value) : null;
    if (!next) return;
    nextCaret.current = next.caret;
    setText(next.text);
    setCaret(next.caret);
    field.current?.focus();
  };
  const mainAsks = questions.some((q) => q.agent === "main");

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const send = async () => {
    const route = routeInput(text, questions);
    if (!route) return;
    const sent = text;
    setText("");
    onSent();
    const asked = tab;
    const restore = () => {
      if (drafts.get(asked)) return;
      drafts.set(asked, sent);
      if (getTab() === asked) setLocalText((current) => current || sent);
    };
    try {
      const res = await api<InputReply>(route.path, route.body);
      if (!res.notice || asked !== getTab()) return;
      onNotice(res.notice, Boolean(res.failed));
      if (res.failed) restore();
    } catch {
      restore();
    }
  };

  const stop = () => {
    setStopping(true);
    api("/api/stop", {}).catch(() => {}).finally(() => setStopping(false));
  };

  return (
    <div className="relative">
    {open && (
      <ul role="listbox" aria-label={token ? "Commands and skills" : "Workspace files"} className="absolute inset-x-0 bottom-full z-20 mb-2 max-h-72 overflow-auto rounded-xl border bg-card p-1 shadow-md">
        {entries.map((entry, i) => (
          <li
            key={entry.key}
            role="option"
            aria-selected={i === active}
            onMouseDown={(e) => {
              e.preventDefault();
              choose(entry.value);
            }}
            onMouseEnter={() => setActive(i)}
            className={cn("flex cursor-pointer items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-sm", i === active && "bg-accent")}
          >
            <span className={cn("font-mono", token ? "font-medium" : "min-w-0 truncate")}>{entry.label}</span>
            {entry.hint && <span className="max-w-[40%] shrink-0 truncate font-mono text-xs text-muted-foreground">{entry.hint}</span>}
            {entry.badge && <span className="rounded-full border px-1.5 text-[11px] text-muted-foreground">{entry.badge}</span>}
            {entry.description && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{entry.description}</span>}
          </li>
        ))}
      </ul>
    )}
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className={cn("overflow-hidden rounded-2xl border bg-card shadow-xs", waiting && "border-attention")}
    >
      {waiting && (
        <div className="flex flex-wrap items-center gap-2 border-b border-attention bg-attention-soft px-3 py-2 text-[13px] font-medium text-attention-foreground">
          <span className="size-2 animate-blink rounded-full bg-attention" />
          <span className="min-w-48 flex-1">Paused: {waiting}</span>
          <button type="button" onClick={onGoToAsk} className="font-semibold underline underline-offset-2">Go to request</button>
        </div>
      )}
      <div className="flex flex-col gap-2 px-3 py-2.5">
        <div className="relative">
        {ghost && (
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden break-words whitespace-pre-wrap">
            <span className="invisible">{text}</span>
            <span className="text-muted-foreground">{ghost}</span>
          </div>
        )}
        <textarea
          ref={field}
          rows={1}
          value={text}
          aria-label="Message"
          placeholder={mainAsks ? "Answer main's question" : PLACEHOLDER}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            setClosedAt(null);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (open && !e.nativeEvent.isComposing) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => (i + (e.key === "ArrowDown" ? 1 : entries.length - 1)) % entries.length);
                return;
              }
              // Enter on a name that is already complete sends it: the menu would only add a space.
              if (e.key === "Tab" || (e.key === "Enter" && !entries[active].complete)) {
                e.preventDefault();
                choose(entries[active].value);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setClosedAt(start);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          aria-description={ghost ? `Arguments: ${ghost.trim()}` : undefined}
          className="relative block min-h-10 w-full resize-none border-none bg-transparent outline-none placeholder:text-muted-foreground"
        />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => {
                setText(`${chip} `);
                field.current?.focus();
              }}
              className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              {chip}
            </button>
          ))}
          <span className="flex-1" />
          {busy && (
            <IconAction label="Stop the current reply (sub-agents keep going)" variant="outline" disabled={stopping} onClick={stop}>
              <SquareIcon className="size-3 fill-current" />
            </IconAction>
          )}
          <IconAction label="Send" type="submit" variant="default" disabled={!text.trim()}>
            <ArrowUpIcon />
          </IconAction>
        </div>
      </div>
    </form>
    </div>
  );
}

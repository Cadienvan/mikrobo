import { useEffect, useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

function useElapsed(since: string | null | undefined, live: boolean): number | null {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  const start = since ? Date.parse(since) : NaN;
  return live && Number.isFinite(start) ? Math.max(0, Math.round((now - start) / 1000)) : null;
}

type Props = { text: string; seconds: number | null; since?: string | null; live?: boolean };

export function Reasoning({ text, seconds, since, live = false }: Props) {
  const [open, setOpen] = useState(false);
  const elapsed = useElapsed(since, live);
  const label = live ? `Thinking…${elapsed !== null ? ` · ${elapsed}s` : ""}` : `Reasoning${seconds !== null ? ` · ${seconds}s` : ""}`;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        disabled={!text}
        className={cn("flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground disabled:cursor-default", live && "animate-blink")}
      >
        <ChevronRightIcon className={cn("size-3.5 transition-transform", open && "rotate-90", !text && "invisible")} aria-hidden />
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-2 max-h-80 overflow-y-auto border-l-2 pl-3 text-[13px] whitespace-pre-wrap text-muted-foreground">{text}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

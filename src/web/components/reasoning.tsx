import { useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

export function Reasoning({ text, seconds, live = false }: { text: string; seconds: number | null; live?: boolean }) {
  const [open, setOpen] = useState(false);
  const label = live ? "Thinking…" : `Reasoning${seconds !== null ? ` · ${seconds}s` : ""}`;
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

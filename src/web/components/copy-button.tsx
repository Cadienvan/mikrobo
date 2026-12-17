import { useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function CopyButton({ text, className, label = "Copy" }: { text: () => string; className?: string; label?: string }) {
  const [state, setState] = useState<"idle" | "ok" | "failed">("idle");
  const copy = async () => {
    const ok = await navigator.clipboard.writeText(text()).then(() => true, () => false);
    setState(ok ? "ok" : "failed");
    setTimeout(() => setState("idle"), 1200);
  };
  const tip = state === "ok" ? "Copied" : state === "failed" ? "Copy failed" : label;
  return (
    <button
      type="button"
      onClick={copy}
      title={tip}
      aria-label={tip}
      className={cn("inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground", className)}
    >
      {state === "ok" ? <CheckIcon className="size-3.5 text-success" /> : <CopyIcon className="size-3.5" />}
    </button>
  );
}

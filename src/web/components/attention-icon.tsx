import { CircleCheckIcon, Loader2Icon, MessageCircleQuestionIcon, MessageSquareIcon, ShieldAlertIcon, TriangleAlertIcon } from "lucide-react";
import type { Attention } from "@client/attention.js";
import { cn } from "@/lib/utils";

export function AttentionIcon({ attention, className }: { attention: Attention; className?: string }) {
  const common = cn("size-4 shrink-0", className);
  switch (attention.state) {
    case "needs-you":
      return attention.kind === "approval"
        ? <ShieldAlertIcon role="img" aria-label={attention.label} className={cn(common, "animate-blink fill-attention-muted text-attention")} />
        : <MessageCircleQuestionIcon role="img" aria-label={attention.label} className={cn(common, "animate-blink fill-attention-muted text-attention")} />;
    case "working":
      return <Loader2Icon role="img" aria-label={attention.label} className={cn(common, "animate-spin text-working")} />;
    case "error":
      return <TriangleAlertIcon role="img" aria-label={attention.label} className={cn(common, "text-destructive")} />;
    case "unread":
      return <CircleCheckIcon role="img" aria-label={attention.label} className={cn(common, "text-success")} />;
    default:
      return <MessageSquareIcon role="img" aria-label={attention.label} className={cn(common, "text-muted-foreground")} />;
  }
}

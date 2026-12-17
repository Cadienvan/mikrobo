import { BellIcon, BellOffIcon, BellRingIcon } from "lucide-react";
import type { Permission } from "@/hooks/use-attention-signals";
import { cn } from "@/lib/utils";
import { IconAction } from "./icon-action";

const LABELS: Record<Exclude<Permission, "unsupported">, string> = {
  granted: "Desktop notifications on: you are told when an agent waits for you",
  denied: "Desktop notifications blocked in the browser settings",
  default: "Turn on desktop notifications for approvals and questions",
};

export function NotificationBell({ permission, onRequest }: { permission: Permission; onRequest: () => void }) {
  if (permission === "unsupported") return null;
  const Icon = permission === "granted" ? BellRingIcon : permission === "denied" ? BellOffIcon : BellIcon;
  return (
    <IconAction label={LABELS[permission]} onClick={onRequest} aria-disabled={permission !== "default"}>
      <Icon className={cn("size-[18px]", permission === "granted" && "text-success", permission === "denied" && "text-muted-foreground")} />
    </IconAction>
  );
}

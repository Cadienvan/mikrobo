import { useEffect, useRef, useState } from "react";
import { documentTitle, emptyAlertMemory, newAlerts, totalPending } from "@client/attention.js";
import type { StateMessage } from "@client/protocol.js";

export type Permission = NotificationPermission | "unsupported";

const permissionNow = (): Permission => ("Notification" in window ? Notification.permission : "unsupported");

function setFavicon(attention: boolean) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const href = attention ? "/favicon-attention.svg" : "/favicon.svg";
  if (link && !link.href.endsWith(href)) link.href = href;
}

export function useAttentionSignals(server: StateMessage | null, activeTab: string | null, onOpenTab: (tab: string) => void) {
  const [permission, setPermission] = useState<Permission>(permissionNow);
  const memory = useRef(emptyAlertMemory());
  const primed = useRef(false);
  const openTab = useRef(onOpenTab);
  openTab.current = onOpenTab;

  useEffect(() => {
    if (!server) return;
    const total = totalPending(server.tabs);
    document.title = documentTitle(server.workspace, total);
    setFavicon(total > 0);

    const { alerts, memory: next } = newAlerts(memory.current, server, activeTab);
    memory.current = next;
    // The first state only fills the memory: what was already waiting at load is not news.
    if (!primed.current) return void (primed.current = true);
    if (permission !== "granted" || (document.visibilityState === "visible" && document.hasFocus())) return;
    for (const alert of alerts) {
      const who = alert.agent ?? (server.tabs.find((t) => t.id === alert.tab)?.title || "A tab");
      const body = alert.kind === "approval" ? `${who} needs your approval` : `${who} has a question`;
      const n = new Notification("MIKROBO", { body, tag: `${alert.tab}:${alert.kind}` });
      n.onclick = () => {
        window.focus();
        openTab.current(alert.tab);
        n.close();
      };
    }
  }, [server, activeTab, permission]);

  const request = async () => {
    if (permission !== "default") return;
    setPermission(await Notification.requestPermission());
  };
  return { permission, request };
}

import { useCallback, useEffect, useRef, useState } from "react";
import { initialState, reduce, type SessionState } from "@client/session-state.js";
import { nextUnread } from "@client/attention.js";
import type { StreamMessage, TabInfo } from "@client/protocol.js";
import { getTab, openStream, setTab, type StreamStatus } from "@/lib/api";

export function useSession() {
  const [state, setState] = useState<SessionState>(initialState);
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const [unread, setUnread] = useState<Set<string>>(new Set());
  const [tab, setTabState] = useState<string | null>(getTab());
  const [connection, setConnection] = useState(0);
  const queue = useRef<StreamMessage[]>([]);
  const frame = useRef(0);
  const prevTabs = useRef<TabInfo[]>([]);

  const flush = useCallback(() => {
    frame.current = 0;
    const batch = queue.current;
    queue.current = [];
    setState((s) => reduce(s, batch));
  }, []);

  useEffect(() => {
    setState((s) => ({ ...initialState(), server: s.server && { ...s.server, pending: [], questions: [] } }));
    const stop = openStream(
      (messages) => {
        queue.current.push(...messages);
        if (!frame.current) frame.current = requestAnimationFrame(flush);
      },
      setStatus,
    );
    return () => {
      stop();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      queue.current = [];
    };
  }, [connection, flush]);

  // The server may answer for another tab than the one asked (the asked one is gone).
  useEffect(() => {
    if (state.tab && state.tab !== getTab()) {
      setTab(state.tab);
      setTabState(state.tab);
    }
  }, [state.tab]);

  useEffect(() => {
    const tabs = state.server?.tabs;
    if (!tabs) return;
    setUnread((u) => nextUnread(prevTabs.current, tabs, getTab(), u));
    prevTabs.current = tabs;
  }, [state.server?.tabs]);

  const switchTab = useCallback((id: string) => {
    if (id === getTab()) return;
    setTab(id);
    setTabState(id);
    setConnection((n) => n + 1);
    setUnread((u) => {
      const next = new Set(u);
      next.delete(id);
      return next;
    });
  }, []);

  useEffect(() => {
    const onHash = () => {
      const id = location.hash.slice(1);
      if (id && id !== getTab()) switchTab(id);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [switchTab]);

  return { state, status, unread, tab: state.tab ?? tab, switchTab };
}

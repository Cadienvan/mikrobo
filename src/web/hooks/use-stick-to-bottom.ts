import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

export function useStickToBottom(ref: RefObject<HTMLElement | null>, deps: unknown[]) {
  const stick = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => (stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 80);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [ref]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return {
    toBottom: () => {
      stick.current = true;
      const el = ref.current;
      if (el) el.scrollTop = el.scrollHeight;
    },
  };
}

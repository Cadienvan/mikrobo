import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const BOTTOM_PX = 24; // this close to the end counts as "at the end"

// The view follows new content only while the user is at the end, like any chat: scrolling up leaves it where it is
// (atBottom turns false, for a "Jump to bottom"), and coming back to the end makes it follow again.
export function useStickToBottom(ref: RefObject<HTMLElement | null>, deps: unknown[]) {
  const stick = useRef(true);
  const [atBottom, setAtBottom] = useState(true);

  const follow = useCallback((on: boolean) => {
    stick.current = on;
    setAtBottom(on);
  }, []);

  const pin = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [ref]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => follow(el.scrollTop + el.clientHeight >= el.scrollHeight - BOTTOM_PX);
    // Content that grows without a new event (a card that opens, a long answer laid out, the box of asks that
    // takes room below) moves the end too: while following, stay on it.
    const resized = new ResizeObserver(() => {
      if (stick.current) pin();
    });
    resized.observe(el);
    if (el.firstElementChild) resized.observe(el.firstElementChild);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      resized.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, [ref, follow, pin]);

  useLayoutEffect(() => {
    if (stick.current) pin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const toBottom = useCallback(() => {
    follow(true);
    pin();
  }, [follow, pin]);

  return { toBottom, atBottom };
}

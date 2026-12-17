import { useEffect, useRef } from "react";
import { XIcon } from "lucide-react";
import { noticeAutoHide } from "@client/requests.js";
import { cn } from "@/lib/utils";
import { Markdown } from "./markdown";

export type NoticeData = { text: string; failed: boolean; key: number };

export function Notice({ notice, onHide }: { notice: NoticeData; onHide: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!noticeAutoHide(notice.text, notice.failed)) return;
    let timer = 0;
    const expire = () => {
      if (box.current?.matches(":hover, :focus-within")) timer = window.setTimeout(expire, 2000);
      else onHide();
    };
    timer = window.setTimeout(expire, 12000);
    return () => clearTimeout(timer);
  }, [notice, onHide]);
  return (
    <div
      ref={box}
      role="status"
      className={cn("relative mb-2 rounded-xl border bg-card px-3.5 py-2.5 pr-10 text-[13px]", notice.failed && "border-destructive bg-destructive-soft")}
    >
      <Markdown text={notice.text} />
      <button type="button" aria-label="Dismiss" onClick={onHide} className="absolute top-2 right-2 rounded p-1 text-muted-foreground hover:text-foreground">
        <XIcon className="size-3.5" />
      </button>
    </div>
  );
}

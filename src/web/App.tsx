import { useCallback, useEffect, useRef, useState } from "react";
import { attentionSummary } from "@client/attention.js";
import { MAIN } from "@client/session-state.js";
import { useSession } from "@/hooks/use-session";
import { useStickToBottom } from "@/hooks/use-stick-to-bottom";
import { useAttentionSignals } from "@/hooks/use-attention-signals";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SidebarContent, type DialogName } from "@/components/sidebar";
import { Header } from "@/components/header";
import { Welcome } from "@/components/timeline";
import { ChatView } from "@/components/chat-view";
import { Composer } from "@/components/composer";
import { Notice, type NoticeData } from "@/components/notice";
import { Asks, goToAsk } from "@/components/asks";
import { ActivityAside } from "@/components/activity-aside";
import { NotificationBell } from "@/components/notification-bell";
import { HistoryDialog } from "@/components/dialogs/history-dialog";
import { SchedulesDialog } from "@/components/dialogs/schedules-dialog";
import { AnalyticsDialog } from "@/components/dialogs/analytics-dialog";
import { ModelsDialog } from "@/components/dialogs/models-dialog";
import { SetupDialog } from "@/components/dialogs/setup-dialog";
import { McpDialog } from "@/components/dialogs/mcp-dialog";

export function App() {
  const { state, status, unread, tab, switchTab: rawSwitch } = useSession();
  const [drawer, setDrawer] = useState(false);
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [notice, setNotice] = useState<NoticeData | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const server = state.server;
  const tabs = server?.tabs ?? [];
  const approvals = server?.pending ?? [];
  const questions = server?.questions ?? [];
  const mine = tabs.find((t) => t.id === tab);
  const waiting = attentionSummary(approvals.length, questions.length);
  const announcement = [...approvals.map((a) => `${a.agent} needs your approval`), ...questions.map((q) => `${q.agent} has a question for you`)].join(". ");
  const othersWaiting = tabs.some((t) => t.approvals + t.questions > 0);

  useEffect(() => setNotice(null), [tab]);
  // The first time the page learns that no model is set up, the setup opens by itself.
  const offered = useRef(false);
  const setupNeeded = server?.setupNeeded ?? false;
  useEffect(() => {
    if (!setupNeeded || offered.current) return;
    offered.current = true;
    setDialog("setup");
  }, [setupNeeded]);
  const switchTab = useCallback((id: string) => {
    setDrawer(false);
    rawSwitch(id);
  }, [rawSwitch]);
  const hideNotice = useCallback(() => setNotice(null), []);
  const signals = useAttentionSignals(server, tab, switchTab);

  const { toBottom, atBottom } = useStickToBottom(scroller, [state.main, state.partials, state.reasoningPartials, state.mainThinking]);
  // Another tab is another conversation: it opens at its end.
  useEffect(() => toBottom(), [tab, toBottom]);

  const sidebar = (
    <SidebarContent
      tabs={tabs}
      activeTab={tab}
      unread={unread}
      onSwitch={switchTab}
      onDialog={(name) => { setDrawer(false); setDialog(name); }}
      extraActions={<NotificationBell permission={signals.permission} onRequest={signals.request} />}
    />
  );
  const dialogProps = (name: DialogName) => ({ open: dialog === name, onOpenChange: (open: boolean) => setDialog(open ? name : null) });

  if (status === "forbidden") {
    return <p className="m-8 text-destructive">Invalid token: open the link MIKROBO printed in the terminal.</p>;
  }

  return (
    <TooltipProvider>
      <div className="flex h-full">
        <div className="hidden w-64 shrink-0 border-r bg-sidebar lg:block">{sidebar}</div>
        <Sheet open={drawer} onOpenChange={setDrawer}>
          <SheetContent side="left" aria-describedby={undefined}>
            <SheetTitle className="sr-only">Sessions</SheetTitle>
            {sidebar}
          </SheetContent>
        </Sheet>

        <main className="flex min-w-0 flex-1 flex-col">
          <Header state={state} activeTab={tab} status={status} anyoneWaiting={othersWaiting} onMenu={() => setDrawer(true)} onGoToAsk={() => goToAsk()} />
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <section aria-label="Conversation" className="flex min-h-0 min-w-0 flex-1 flex-col">
              <ChatView
                scroller={scroller}
                atBottom={atBottom}
                onJumpToBottom={toBottom}
                items={state.main}
                partial={state.partials[MAIN]}
                reasoning={state.reasoningPartials[MAIN]}
                thinking={state.mainThinking}
                thinkingSince={state.mainThinkingSince}
                empty={state.loaded && !state.main.length && !state.mainThinking && <Welcome />}
              />
              <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-4 lg:px-6">
                {(approvals.length > 0 || questions.length > 0) && (
                  <div className="mb-3 max-h-[45vh] overflow-y-auto p-1">
                    <Asks approvals={approvals} questions={questions} />
                  </div>
                )}
                <div aria-live="polite" className="sr-only">{announcement}</div>
                {setupNeeded && (
                  <div role="status" className="mb-2 flex items-center gap-3 rounded-xl border bg-card px-3.5 py-2.5 text-[13px]">
                    <span className="flex-1">No model is set up yet, so MIKROBO cannot answer.</span>
                    <Button size="sm" onClick={() => setDialog("setup")}>Set up</Button>
                  </div>
                )}
                {notice && <Notice key={notice.key} notice={notice} onHide={hideNotice} />}
                {server?.queued.map((text, i) => <div key={i} className="mb-1 text-xs text-muted-foreground">Queued: {text}</div>)}
                <Composer
                  key={tab}
                  tab={tab ?? ""}
                  questions={questions}
                  busy={Boolean(mine?.busy)}
                  waiting={waiting}
                  onGoToAsk={() => goToAsk()}
                  onSent={() => { setNotice(null); toBottom(); }}
                  onNotice={(text, failed) => setNotice({ text, failed, key: Date.now() })}
                />
              </div>
            </section>
            <ActivityAside state={state} />
          </div>
        </main>
      </div>
      <HistoryDialog {...dialogProps("history")} onSwitch={switchTab} />
      <SchedulesDialog {...dialogProps("schedules")} onSwitch={switchTab} />
      <AnalyticsDialog {...dialogProps("analytics")} onSwitch={switchTab} />
      <ModelsDialog {...dialogProps("models")} />
      <SetupDialog {...dialogProps("setup")} />
      <McpDialog {...dialogProps("mcp")} />
    </TooltipProvider>
  );
}

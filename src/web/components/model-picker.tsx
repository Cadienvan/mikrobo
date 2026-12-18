import { useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import type { ConfigReply, TabInfo } from "@client/protocol.js";
import { safeApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EffortSelect, ModelSelect, issueOf } from "./model-select";

const TIERS = ["high", "medium", "low"] as const;

export function TierBadge({ tier }: { tier: string | null }) {
  return (
    <span className={cn("rounded-full px-1.5 text-[11px] font-semibold", tier ? "bg-secondary text-foreground" : "bg-muted text-muted-foreground")}>
      {tier ?? "custom"}
    </span>
  );
}

export function ModelPicker({ tab }: { tab: TabInfo }) {
  const [cfg, setCfg] = useState<ConfigReply | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const res = await safeApi<ConfigReply>("/api/config");
    if (res.error) return setError(res.error);
    setCfg(res);
    setError(null);
  };
  const save = async (patch: Record<string, string>) => {
    const res = await safeApi<ConfigReply>("/api/config", { target: "main", ...patch });
    if (res.error) return setError(res.error);
    setCfg(res);
    setError(null);
  };

  return (
    <Popover onOpenChange={(open) => open && load()}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={`${tab.tier ? `tier ${tab.tier}` : "custom: matches no tier"} · ${tab.model || "no model set up"} · effort ${tab.effort ?? "default"}. Click to change`}
          className="flex h-8 max-w-64 items-center gap-1.5 rounded-md border bg-card px-2 text-[13px] shadow-xs hover:bg-accent"
        >
          {tab.model && <TierBadge tier={tab.tier} />}
          <span className="truncate">{tab.model || "no model"}</span>
          <span className="whitespace-nowrap text-muted-foreground">· {tab.effort ?? "default"}</span>
          <ChevronDownIcon className="size-3.5 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold">Model for this tab {cfg && !cfg.main.tier && <TierBadge tier={null} />}</div>
        {cfg && (
          <div className="flex flex-col gap-2">
            {TIERS.map((tier) => {
              const t = cfg.effective[tier];
              const issue = t.model ? issueOf(cfg, t.model) : "not configured";
              return (
                <button
                  key={tier}
                  type="button"
                  disabled={Boolean(issue)}
                  onClick={() => save({ tier })}
                  className={cn(
                    "flex flex-col items-start gap-0.5 rounded-md border px-2.5 py-1.5 text-left text-[13px] hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60",
                    cfg.main.tier === tier && "border-primary",
                  )}
                >
                  <span className="flex items-center gap-2"><TierBadge tier={tier} /> {t.model ? `${t.model} · ${t.effort ?? "default"}` : "—"}</span>
                  {issue && <span className="text-xs text-destructive">{issue}</span>}
                </button>
              );
            })}
            <label className="mt-1 flex flex-col gap-1 text-xs text-muted-foreground">Model
              <ModelSelect cfg={cfg} value={cfg.main.model} emptyLabel="" label="Model" onChange={(model) => save({ model })} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">Effort
              <EffortSelect value={cfg.main.effort} label="Effort" onChange={(effort) => save({ effort })} />
            </label>
          </div>
        )}
        {(error || cfg?.warning) && <p className="mt-2 text-xs text-destructive">{error || cfg?.warning}</p>}
      </PopoverContent>
    </Popover>
  );
}

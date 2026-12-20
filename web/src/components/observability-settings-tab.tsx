"use client";

import * as React from "react";
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  DatabaseIcon,
  SaveIcon,
  Trash2Icon,
  XCircleIcon,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import type {
  ObservabilitySettings,
  ObservabilitySettingsBundle,
  ObsModelPricing,
} from "@/lib/types";
import { cn } from "@/lib/utils";

interface ObservabilitySettingsTabProps {
  onSettingsUpdated?: (cfg: ObservabilitySettings) => void;
  onPricingUpdated?: () => void;
}

function fmtBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function ObservabilitySettingsTab({
  onSettingsUpdated,
  onPricingUpdated,
}: ObservabilitySettingsTabProps) {
  const [bundle, setBundle] = React.useState<ObservabilitySettingsBundle | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [pruning, setPruning] = React.useState(false);
  const [showAdvanced, setShowAdvanced] = React.useState(false);
  const [testingOTLP, setTestingOTLP] = React.useState(false);
  const [otlpTestResult, setOtlpTestResult] = React.useState<{ ok: boolean; msg: string } | null>(null);

  const [enabled, setEnabled] = React.useState(true);
  const [retentionDays, setRetentionDays] = React.useState(14);
  const [autoRefreshSec, setAutoRefreshSec] = React.useState(0);
  const [otlpEnabled, setOtlpEnabled] = React.useState(false);
  const [otlpEndpoint, setOtlpEndpoint] = React.useState("");

  const [pricingDrafts, setPricingDrafts] = React.useState<Record<number, ObsModelPricing>>({});
  const [savingPricingId, setSavingPricingId] = React.useState<number | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.observabilitySettings();
      setBundle(data);
      setEnabled(data.settings.enabled);
      setRetentionDays(data.settings.trace_retention_days);
      setAutoRefreshSec(data.settings.auto_refresh_sec);
      setOtlpEnabled(data.settings.otlp_export_enabled);
      setOtlpEndpoint(data.settings.otlp_endpoint ?? "");
      const drafts: Record<number, ObsModelPricing> = {};
      for (const p of data.pricing ?? []) {
        drafts[p.profile_id] = { ...p };
      }
      setPricingDrafts(drafts);
    } catch (e) {
      toast.error(`Failed to load observability settings: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      const res = await api.saveObservabilitySettings({
        enabled,
        trace_retention_days: Math.max(1, Math.min(365, Number(retentionDays) || 14)),
        auto_refresh_sec: autoRefreshSec,
        otlp_export_enabled: otlpEnabled,
        otlp_endpoint: otlpEndpoint.trim(),
      });
      setBundle((prev) => (prev ? { ...prev, settings: res.settings, otlp_status: res.otlp_status } : prev));
      setEnabled(res.settings.enabled);
      setRetentionDays(res.settings.trace_retention_days);
      setAutoRefreshSec(res.settings.auto_refresh_sec);
      setOtlpEnabled(res.settings.otlp_export_enabled);
      setOtlpEndpoint(res.settings.otlp_endpoint);
      onSettingsUpdated?.(res.settings);
      toast.success("Observability settings saved");
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handlePrune = async () => {
    setPruning(true);
    try {
      const res = await api.pruneObservabilitySpans(Math.max(1, Math.min(365, Number(retentionDays) || 14)));
      setBundle((prev) => (prev ? { ...prev, storage: res.storage } : prev));
      toast.success(`Pruned ${res.deleted} expired spans older than ${res.retention_days} days`);
    } catch (e) {
      toast.error(`Prune failed: ${(e as Error).message}`);
    } finally {
      setPruning(false);
    }
  };

  const handleTestOTLP = async () => {
    if (!otlpEndpoint.trim()) {
      setOtlpTestResult({ ok: false, msg: "Enter an OTLP HTTP traces endpoint first." });
      return;
    }
    setTestingOTLP(true);
    setOtlpTestResult(null);
    try {
      const res = await api.testObservabilityOTLP(otlpEndpoint.trim());
      if (res.ok) {
        setOtlpTestResult({ ok: true, msg: `Connected (${res.latency_ms}ms)` });
        toast.success(`OTLP endpoint reachable (${res.latency_ms}ms)`);
      } else {
        setOtlpTestResult({ ok: false, msg: res.error || "Connection failed" });
        toast.error(res.error || "OTLP test failed");
      }
    } catch (e) {
      setOtlpTestResult({ ok: false, msg: (e as Error).message });
    } finally {
      setTestingOTLP(false);
    }
  };

  const updateDraftField = (
    id: number,
    field: "price_input_per_m" | "price_output_per_m" | "price_cache_read_per_m" | "price_cache_write_per_m",
    raw: string,
  ) => {
    const val = Number.parseFloat(raw);
    setPricingDrafts((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return { ...prev, [id]: { ...cur, [field]: Number.isFinite(val) && val >= 0 ? val : 0 } };
    });
  };

  const handleSavePricing = async (id: number) => {
    const row = pricingDrafts[id];
    if (!row) return;
    setSavingPricingId(id);
    try {
      const res = await api.updateObservabilityPricing(id, {
        price_input_per_m: row.price_input_per_m,
        price_output_per_m: row.price_output_per_m,
        price_cache_read_per_m: row.price_cache_read_per_m,
        price_cache_write_per_m: row.price_cache_write_per_m,
      });
      setBundle((prev) => (prev ? { ...prev, pricing: res.pricing } : prev));
      onPricingUpdated?.();
      toast.success(`Saved pricing for "${row.profile_name}"`);
    } catch (e) {
      toast.error(`Pricing update failed: ${(e as Error).message}`);
    } finally {
      setSavingPricingId(null);
    }
  };

  if (loading && !bundle) {
    return <p className="py-8 text-center text-xs text-muted-foreground">Loading observability settings...</p>;
  }

  const storage = bundle?.storage;
  const otlpStatus = bundle?.otlp_status;
  const spanTable = storage?.tables.find((t) => t.table === "obs_spans");
  const auditTable = storage?.tables.find((t) => t.table === "guardrail_audit");

  return (
    <div className="max-w-3xl space-y-4">
      {/* Core Card: Collection, Retention & Storage Summary */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Collection &amp; Retention</CardTitle>
          <CardDescription>
            Core controls for native trace collection, span retention, and dashboard refresh.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4 rounded-md border p-3">
            <div className="space-y-0.5">
              <Label htmlFor="obs-enabled" className="text-sm font-medium">
                Native Trace Collection
              </Label>
              <p className="text-xs text-muted-foreground">
                Record W3C spans into PostgreSQL. Disabling never affects Guardrail enforcement or Guardrail Audit.
              </p>
            </div>
            <Switch id="obs-enabled" checked={enabled} onCheckedChange={setEnabled} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="obs-retention" className="text-xs">
                Trace Retention (days)
              </Label>
              <Input
                id="obs-retention"
                type="number"
                min={1}
                max={365}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
                className="h-8 text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                Automatically prunes expired <code className="font-mono">obs_spans</code> only (1–365 days).
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="obs-refresh" className="text-xs">
                Dashboard Auto Refresh
              </Label>
              <Select value={String(autoRefreshSec)} onValueChange={(v) => setAutoRefreshSec(Number(v))}>
                <SelectTrigger id="obs-refresh" className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Off (manual)</SelectItem>
                  <SelectItem value="10">Every 10s</SelectItem>
                  <SelectItem value="30">Every 30s</SelectItem>
                  <SelectItem value="60">Every 60s</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Auto-refreshes metrics while this page is visible.
              </p>
            </div>
          </div>

          {/* Compact Storage & Cleanup Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/20 px-3 py-2.5 text-xs">
            <div className="flex items-start gap-2 text-muted-foreground">
              <DatabaseIcon className="mt-0.5 size-3.5 shrink-0" />
              <div className="space-y-0.5">
                <div className="text-foreground">
                  <span className="font-medium">Trace spans:</span>{" "}
                  <span className="font-mono">{(spanTable?.rows ?? 0).toLocaleString()}</span> ({fmtBytes(spanTable?.size_bytes ?? 0)})
                  {" · "}
                  <span className="font-medium">Total telemetry:</span>{" "}
                  <span className="font-mono">{fmtBytes(storage?.total_bytes ?? 0)}</span>
                </div>
                <div className="text-[11px]">
                  Guardrail Audit ({(auditTable?.rows ?? 0).toLocaleString()} rows) is protected and never pruned. Raw prompts/responses are never stored.
                </div>
              </div>
            </div>
            <Button size="sm" variant="outline" className="h-7 shrink-0 text-xs" disabled={pruning} onClick={handlePrune}>
              <Trash2Icon className="size-3.5" />
              {pruning ? "Pruning..." : `Prune >${retentionDays}d`}
            </Button>
          </div>

          <div className="flex justify-end">
            <Button size="sm" disabled={saving} onClick={handleSaveSettings}>
              <SaveIcon className="size-3.5" />
              {saving ? "Saving..." : "Save Settings"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Collapsible Advanced Settings (Model Pricing + Optional OTLP Export) */}
      <div className="rounded-lg border">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/30 hover:text-foreground"
        >
          <span>Advanced settings (Model pricing &amp; optional OTLP/HTTP export)</span>
          <ChevronDownIcon className={cn("size-4 transition-transform", showAdvanced && "rotate-180")} />
        </button>

        {showAdvanced && (
          <div className="space-y-5 border-t p-4">
            {/* Section A: Model Pricing (Estimated Cost) */}
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-medium">Model Pricing (per 1M tokens)</h3>
                <p className="text-xs text-muted-foreground">
                  Optional rates for paid API profiles. Keep all zeros for free local Ollama models to display <code className="font-mono">N/A</code>.
                </p>
              </div>
              {(bundle?.pricing ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">No LLM profiles configured yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {(bundle?.pricing ?? []).map((p) => {
                    const d = pricingDrafts[p.profile_id] ?? p;
                    return (
                      <div key={p.profile_id} className="space-y-2.5 rounded-md border bg-muted/15 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-xs font-medium">{p.profile_name}</span>
                            <Badge variant="outline" className="ml-1.5 text-[10px]">
                              {p.format}
                            </Badge>
                            <span className="ml-2 font-mono text-[11px] text-muted-foreground">{p.model}</span>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs"
                            disabled={savingPricingId === p.profile_id}
                            onClick={() => void handleSavePricing(p.profile_id)}
                          >
                            {savingPricingId === p.profile_id ? "Saving..." : "Save"}
                          </Button>
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <div className="space-y-1">
                            <Label className="text-[11px] text-muted-foreground">Input / 1M</Label>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              value={d.price_input_per_m}
                              onChange={(e) => updateDraftField(p.profile_id, "price_input_per_m", e.target.value)}
                              className="h-7 font-mono text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px] text-muted-foreground">Output / 1M</Label>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              value={d.price_output_per_m}
                              onChange={(e) => updateDraftField(p.profile_id, "price_output_per_m", e.target.value)}
                              className="h-7 font-mono text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px] text-muted-foreground">Cache Read / 1M</Label>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              value={d.price_cache_read_per_m}
                              onChange={(e) => updateDraftField(p.profile_id, "price_cache_read_per_m", e.target.value)}
                              className="h-7 font-mono text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px] text-muted-foreground">Cache Write / 1M</Label>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              value={d.price_cache_write_per_m}
                              onChange={(e) => updateDraftField(p.profile_id, "price_cache_write_per_m", e.target.value)}
                              className="h-7 font-mono text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Section B: Optional OTLP/HTTP Export */}
            <div className="space-y-3 border-t pt-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-medium">External OTLP/HTTP Export</h3>
                  <p className="text-xs text-muted-foreground">
                    Optionally forward spans as OTLP/HTTP JSON (Jaeger, Tempo, OTel Collector). Off by default for offline use.
                  </p>
                </div>
                <Switch id="obs-otlp-enabled" checked={otlpEnabled} onCheckedChange={setOtlpEnabled} />
              </div>

              <div className="flex gap-2">
                <Input
                  id="obs-otlp-url"
                  value={otlpEndpoint}
                  onChange={(e) => setOtlpEndpoint(e.target.value)}
                  placeholder="http://127.0.0.1:4318/v1/traces"
                  className="h-8 font-mono text-xs"
                />
                <Button size="sm" variant="outline" className="h-8 shrink-0 text-xs" disabled={testingOTLP} onClick={handleTestOTLP}>
                  {testingOTLP ? "Testing..." : "Test Endpoint"}
                </Button>
                <Button size="sm" className="h-8 shrink-0 text-xs" disabled={saving} onClick={handleSaveSettings}>
                  Save
                </Button>
              </div>
              {otlpTestResult && (
                <p className={`flex items-center gap-1.5 text-xs ${otlpTestResult.ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
                  {otlpTestResult.ok ? <CheckCircle2Icon className="size-3.5" /> : <XCircleIcon className="size-3.5" />}
                  {otlpTestResult.msg}
                </p>
              )}
              <div className="flex flex-wrap gap-4 text-[11px] text-muted-foreground">
                <span>Exported: <strong className="font-mono text-foreground">{otlpStatus?.exported ?? 0}</strong></span>
                <span>Dropped: <strong className="font-mono text-foreground">{otlpStatus?.dropped ?? 0}</strong></span>
                {otlpStatus?.last_error && <span className="text-destructive">Last error: {otlpStatus.last_error}</span>}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

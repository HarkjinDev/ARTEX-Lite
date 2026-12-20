"use client";

import * as React from "react";
import {
  CheckCircle2Icon,
  DatabaseIcon,
  DollarSignIcon,
  LockIcon,
  RadioIcon,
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import type {
  ObservabilitySettings,
  ObservabilitySettingsBundle,
  ObsModelPricing,
} from "@/lib/types";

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

function fmtTimestamp(ts?: string): string {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString("sv-SE", { hour12: false });
}

export function ObservabilitySettingsTab({
  onSettingsUpdated,
  onPricingUpdated,
}: ObservabilitySettingsTabProps) {
  const [bundle, setBundle] = React.useState<ObservabilitySettingsBundle | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [pruning, setPruning] = React.useState(false);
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
      toast.success(`Saved pricing for profile "${row.profile_name}"`);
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

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Card 1: Collection, Retention & Privacy */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Collection &amp; Retention</CardTitle>
            <CardDescription>
              Control native OpenTelemetry span recording, retention cleanup, and dashboard refresh.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-md border p-3">
              <div className="space-y-0.5">
                <Label htmlFor="obs-enabled" className="text-sm font-medium">
                  Native Trace Collection
                </Label>
                <p className="text-xs text-muted-foreground">
                  Record W3C trace spans into PostgreSQL. Disabling never affects Guardrail enforcement or Guardrail Audit.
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
                  Applies to <code className="font-mono">obs_spans</code> only (1–365 days).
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
                  Automatically refreshes metrics while this tab is visible.
                </p>
              </div>
            </div>

            <div className="space-y-1.5 rounded-md border bg-muted/20 p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium">
                <LockIcon className="size-3.5 text-muted-foreground" />
                Immutable Privacy Guarantees
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Badge variant="outline" className="text-[11px]">
                  Raw Prompt Storage: Disabled
                </Badge>
                <Badge variant="outline" className="text-[11px]">
                  Raw Response Storage: Disabled
                </Badge>
                <Badge variant="outline" className="border-emerald-500/40 text-[11px] text-emerald-600 dark:text-emerald-400">
                  Guardrail Audit: Protected
                </Badge>
              </div>
            </div>

            <div className="flex justify-end">
              <Button size="sm" disabled={saving} onClick={handleSaveSettings}>
                <SaveIcon className="size-3.5" />
                {saving ? "Saving..." : "Save Settings"}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Optional OTLP/HTTP Export */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <RadioIcon className="size-4 text-muted-foreground" />
                Optional OTLP/HTTP Export
              </CardTitle>
              <Badge variant="outline" className="text-[11px]">
                {otlpStatus?.enabled ? "Active" : "Off (Offline-safe)"}
              </Badge>
            </div>
            <CardDescription>
              Optionally forward spans as standard OpenTelemetry OTLP/HTTP JSON to an external collector (Jaeger, Grafana Tempo, OTel Collector). Non-blocking: failures never impact agent execution.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-md border p-3">
              <div className="space-y-0.5">
                <Label htmlFor="obs-otlp-enabled" className="text-sm font-medium">
                  Enable OTLP/HTTP Forwarding
                </Label>
                <p className="text-xs text-muted-foreground">
                  Keep disabled in air-gapped or local-only environments.
                </p>
              </div>
              <Switch id="obs-otlp-enabled" checked={otlpEnabled} onCheckedChange={setOtlpEnabled} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="obs-otlp-url" className="text-xs">
                OTLP Traces Endpoint (HTTP JSON)
              </Label>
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
              </div>
              {otlpTestResult && (
                <p className={`flex items-center gap-1.5 text-xs ${otlpTestResult.ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
                  {otlpTestResult.ok ? <CheckCircle2Icon className="size-3.5" /> : <XCircleIcon className="size-3.5" />}
                  {otlpTestResult.msg}
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-md border bg-muted/20 p-2.5 text-xs">
              <div>
                <div className="text-[11px] text-muted-foreground">Exported</div>
                <div className="font-mono font-medium tabular-nums">{otlpStatus?.exported ?? 0}</div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">Dropped</div>
                <div className="font-mono font-medium tabular-nums">{otlpStatus?.dropped ?? 0}</div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">Last Sent</div>
                <div className="truncate font-mono text-[11px]">{fmtTimestamp(otlpStatus?.last_sent)}</div>
              </div>
            </div>
            {otlpStatus?.last_error && (
              <p className="text-xs text-destructive">Last export error: {otlpStatus.last_error}</p>
            )}

            <div className="flex justify-end">
              <Button size="sm" disabled={saving} onClick={handleSaveSettings}>
                <SaveIcon className="size-3.5" />
                {saving ? "Saving..." : "Save OTLP Settings"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Card 3: PostgreSQL Storage & Retention Cleanup */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <DatabaseIcon className="size-4 text-muted-foreground" />
              Telemetry Storage &amp; Cleanup
            </CardTitle>
            <CardDescription>
              PostgreSQL footprint across observability and audit tables (Total: {fmtBytes(storage?.total_bytes ?? 0)}
              {storage?.oldest_span_ts ? ` · Oldest span: ${fmtTimestamp(storage.oldest_span_ts)}` : ""}).
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" disabled={pruning} onClick={handlePrune}>
            <Trash2Icon className="size-3.5" />
            {pruning ? "Pruning..." : `Prune Spans Older Than ${retentionDays}d`}
          </Button>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Table</TableHead>
                <TableHead className="text-right">Rows</TableHead>
                <TableHead className="text-right">Disk Size</TableHead>
                <TableHead>Policy</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(storage?.tables ?? []).map((t) => (
                <TableRow key={t.table}>
                  <TableCell className="text-xs font-medium">
                    {t.label}{" "}
                    <code className="ml-1 rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {t.table}
                    </code>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums">{t.rows.toLocaleString()}</TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums">{fmtBytes(t.size_bytes)}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {t.protected && (
                      <Badge variant="outline" className="mr-1.5 border-emerald-500/40 text-[10px] text-emerald-600 dark:text-emerald-400">
                        Protected
                      </Badge>
                    )}
                    {t.note}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Card 4: Model Pricing (Estimated Cost per 1M tokens) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <DollarSignIcon className="size-4 text-muted-foreground" />
            Model Pricing (Estimated Cost)
          </CardTitle>
          <CardDescription>
            Optional per-1M-token rates per LLM profile (USD/EUR unit-agnostic display). Leave all zeros for free local Ollama models to display <code className="font-mono">N/A</code> instead of $0.00.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Profile</TableHead>
                <TableHead>Model</TableHead>
                <TableHead className="w-28 text-right">Input / 1M</TableHead>
                <TableHead className="w-28 text-right">Output / 1M</TableHead>
                <TableHead className="w-32 text-right">Cache Read / 1M</TableHead>
                <TableHead className="w-32 text-right">Cache Write / 1M</TableHead>
                <TableHead className="w-20 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(bundle?.pricing ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-6 text-center text-xs text-muted-foreground">
                    No LLM profiles configured yet.
                  </TableCell>
                </TableRow>
              ) : (
                (bundle?.pricing ?? []).map((p) => {
                  const d = pricingDrafts[p.profile_id] ?? p;
                  return (
                    <TableRow key={p.profile_id}>
                      <TableCell className="text-xs font-medium">
                        {p.profile_name}
                        <Badge variant="outline" className="ml-1.5 text-[10px]">
                          {p.format}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{p.model}</TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          value={d.price_input_per_m}
                          onChange={(e) => updateDraftField(p.profile_id, "price_input_per_m", e.target.value)}
                          className="ml-auto h-7 w-24 text-right font-mono text-xs"
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          value={d.price_output_per_m}
                          onChange={(e) => updateDraftField(p.profile_id, "price_output_per_m", e.target.value)}
                          className="ml-auto h-7 w-24 text-right font-mono text-xs"
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          value={d.price_cache_read_per_m}
                          onChange={(e) => updateDraftField(p.profile_id, "price_cache_read_per_m", e.target.value)}
                          className="ml-auto h-7 w-24 text-right font-mono text-xs"
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          value={d.price_cache_write_per_m}
                          onChange={(e) => updateDraftField(p.profile_id, "price_cache_write_per_m", e.target.value)}
                          className="ml-auto h-7 w-24 text-right font-mono text-xs"
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          disabled={savingPricingId === p.profile_id}
                          onClick={() => void handleSavePricing(p.profile_id)}
                        >
                          {savingPricingId === p.profile_id ? "..." : "Save"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

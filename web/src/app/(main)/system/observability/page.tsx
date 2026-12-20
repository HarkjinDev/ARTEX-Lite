"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ActivityIcon,
  BotIcon,
  BrainIcon,
  ChevronRightIcon,
  ClockIcon,
  RefreshCwIcon,
  SearchIcon,
  ShieldAlertIcon,
  WrenchIcon,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { ObservabilitySettingsTab } from "@/components/observability-settings-tab";
import { TraceExplorerTab } from "@/components/trace-explorer-tab";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import type { ObservabilityLLMPage, ObservabilitySummary, ObservabilityToolPage } from "@/lib/types";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;

const RANGE_OPTIONS = [
  { value: "15m", label: "Last 15m" },
  { value: "1h", label: "Last 1h" },
  { value: "6h", label: "Last 6h" },
  { value: "24h", label: "Last 24h" },
  { value: "7d", label: "Last 7d" },
  { value: "30d", label: "Last 30d" },
  { value: "all", label: "All time" },
];

const tokenChartConfig = {
  input_tokens: { label: "Input", color: "hsl(217 91% 60%)" },
  cache_read_tokens: { label: "Cache read", color: "hsl(160 60% 45%)" },
  output_tokens: { label: "Output", color: "hsl(263 70% 60%)" },
} satisfies ChartConfig;

const callChartConfig = {
  llm_calls: { label: "LLM calls", color: "hsl(217 91% 60%)" },
  tool_calls: { label: "Tool/MCP", color: "hsl(160 60% 45%)" },
  blocks: { label: "Blocks", color: "hsl(0 72% 51%)" },
} satisfies ChartConfig;

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return String(n);
}

function fmtLatency(ms: number): string {
  if (ms <= 0) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${ms}ms`;
}

function fmtCost(v?: number | null): string {
  if (v === undefined || v === null) return "N/A";
  if (v > 0 && v < 0.0001) return "<$0.0001";
  return `$${v.toFixed(v >= 1 ? 2 : 4)}`;
}

function fmtTimestamp(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString("sv-SE", { hour12: false });
}

export default function ObservabilityPage() {
  return (
    <React.Suspense fallback={<div className="p-6 text-xs text-muted-foreground">Loading observability...</div>}>
      <ObservabilityPageInner />
    </React.Suspense>
  );
}

function ObservabilityPageInner() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") || "overview";
  const initialTaskId = searchParams.get("task_id") || "all";

  const [tab, setTab] = React.useState(
    ["overview", "llm", "tools", "mcp", "traces", "settings"].includes(initialTab) ? initialTab : "overview",
  );
  const [range, setRange] = React.useState(initialTaskId !== "all" ? "all" : "7d");
  const [taskId, setTaskId] = React.useState(initialTaskId);
  const [agent, setAgent] = React.useState("all");
  const [model, setModel] = React.useState("all");
  const [traceRefreshKey, setTraceRefreshKey] = React.useState(0);
  const [autoRefreshSec, setAutoRefreshSec] = React.useState(0);

  React.useEffect(() => {
    api
      .observabilitySettings()
      .then((b) => setAutoRefreshSec(b.settings.auto_refresh_sec || 0))
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    const qpTab = searchParams.get("tab");
    const qpTask = searchParams.get("task_id");
    if (qpTab && ["overview", "llm", "tools", "mcp", "traces", "settings"].includes(qpTab)) {
      setTab(qpTab);
    }
    if (qpTask) {
      setTaskId(qpTask);
      setRange("all");
    }
  }, [searchParams]);

  const [summary, setSummary] = React.useState<ObservabilitySummary | null>(null);
  const [loadingSummary, setLoadingSummary] = React.useState(true);
  const [error, setError] = React.useState("");

  // LLM tab pagination
  const [llmPage, setLlmPage] = React.useState<ObservabilityLLMPage | null>(null);
  const [llmPageIdx, setLlmPageIdx] = React.useState(0);
  const [loadingLlm, setLoadingLlm] = React.useState(false);

  // Local Tools tab state
  const [toolQuery, setToolQuery] = React.useState("");
  const [toolPage, setToolPage] = React.useState<ObservabilityToolPage | null>(null);
  const [toolPageIdx, setToolPageIdx] = React.useState(0);
  const [loadingTools, setLoadingTools] = React.useState(false);
  const [expandedToolIds, setExpandedToolIds] = React.useState<Set<number>>(() => new Set());

  // MCP tab state
  const [mcpQuery, setMcpQuery] = React.useState("");
  const [mcpPage, setMcpPage] = React.useState<ObservabilityToolPage | null>(null);
  const [mcpPageIdx, setMcpPageIdx] = React.useState(0);
  const [loadingMcp, setLoadingMcp] = React.useState(false);
  const [expandedMcpIds, setExpandedMcpIds] = React.useState<Set<number>>(() => new Set());

  const loadSummary = React.useCallback(async () => {
    setLoadingSummary(true);
    setError("");
    try {
      const res = await api.observabilitySummary({ range, task_id: taskId, agent, model });
      setSummary(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingSummary(false);
    }
  }, [range, taskId, agent, model]);

  const loadLlm = React.useCallback(async () => {
    setLoadingLlm(true);
    try {
      const res = await api.observabilityLLM({
        range,
        task_id: taskId,
        agent,
        model,
        limit: PAGE_SIZE,
        offset: llmPageIdx * PAGE_SIZE,
      });
      setLlmPage(res);
    } catch {
      /* handled by summary error if backend is unreachable */
    } finally {
      setLoadingLlm(false);
    }
  }, [range, taskId, agent, model, llmPageIdx]);

  const loadTools = React.useCallback(async () => {
    setLoadingTools(true);
    try {
      const res = await api.observabilityTools({
        range,
        task_id: taskId,
        agent,
        kind: "tool",
        q: toolQuery,
        limit: PAGE_SIZE,
        offset: toolPageIdx * PAGE_SIZE,
      });
      setToolPage(res);
    } catch {
      /* ignore transient */
    } finally {
      setLoadingTools(false);
    }
  }, [range, taskId, agent, toolQuery, toolPageIdx]);

  const loadMcp = React.useCallback(async () => {
    setLoadingMcp(true);
    try {
      const res = await api.observabilityTools({
        range,
        task_id: taskId,
        agent,
        kind: "mcp",
        q: mcpQuery,
        limit: PAGE_SIZE,
        offset: mcpPageIdx * PAGE_SIZE,
      });
      setMcpPage(res);
    } catch {
      /* ignore transient */
    } finally {
      setLoadingMcp(false);
    }
  }, [range, taskId, agent, mcpQuery, mcpPageIdx]);

  React.useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  React.useEffect(() => {
    if (tab === "llm") void loadLlm();
  }, [tab, loadLlm]);

  React.useEffect(() => {
    if (tab === "tools") void loadTools();
  }, [tab, loadTools]);

  React.useEffect(() => {
    if (tab === "mcp") void loadMcp();
  }, [tab, loadMcp]);

  const refreshAll = React.useCallback(() => {
    void loadSummary();
    if (tab === "llm") void loadLlm();
    if (tab === "tools") void loadTools();
    if (tab === "mcp") void loadMcp();
    if (tab === "traces") setTraceRefreshKey((k) => k + 1);
  }, [loadSummary, loadLlm, loadTools, loadMcp, tab]);

  React.useEffect(() => {
    if (autoRefreshSec <= 0 || tab === "settings") return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        refreshAll();
      }
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(id);
  }, [autoRefreshSec, tab, refreshAll]);

  const resetPages = () => {
    setLlmPageIdx(0);
    setToolPageIdx(0);
    setMcpPageIdx(0);
  };

  const toggleToolRow = (id: number) => {
    setExpandedToolIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleMcpRow = (id: number) => {
    setExpandedMcpIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const kpis = summary?.kpis;
  const localToolSummary = React.useMemo(
    () => (summary?.by_tool ?? []).filter((t) => t.kind !== "mcp"),
    [summary?.by_tool],
  );
  const mcpToolSummary = React.useMemo(
    () => (summary?.by_tool ?? []).filter((t) => t.kind === "mcp"),
    [summary?.by_tool],
  );
  const llmTotalPages = Math.max(1, Math.ceil((llmPage?.total ?? 0) / PAGE_SIZE));
  const toolTotalPages = Math.max(1, Math.ceil((toolPage?.total ?? 0) / PAGE_SIZE));
  const mcpTotalPages = Math.max(1, Math.ceil((mcpPage?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Observability</h1>
          <p className="text-sm text-muted-foreground">
            Unified telemetry across LLM calls, agent activity, local tools, MCP servers, and guardrail enforcement.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {autoRefreshSec > 0 && (
            <Badge variant="outline" className="text-[11px] text-muted-foreground">
              Auto {autoRefreshSec}s
            </Badge>
          )}
          <Button size="sm" variant="outline" disabled={loadingSummary || loadingLlm || loadingTools || loadingMcp} onClick={refreshAll}>
            <RefreshCwIcon className={loadingSummary || loadingLlm || loadingTools || loadingMcp ? "animate-spin" : undefined} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Common Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={range}
          onValueChange={(v) => {
            setRange(v);
            resetPages();
          }}
        >
          <SelectTrigger className="h-8 w-32 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RANGE_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={taskId}
          onValueChange={(v) => {
            setTaskId(v);
            resetPages();
          }}
        >
          <SelectTrigger className="h-8 w-52 text-xs">
            <SelectValue placeholder="All tasks" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All tasks</SelectItem>
            {(summary?.available_tasks ?? []).map((t) => (
              <SelectItem key={t.id} value={String(t.id)}>
                #{t.id} · {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={agent}
          onValueChange={(v) => {
            setAgent(v);
            resetPages();
          }}
        >
          <SelectTrigger className="h-8 w-36 text-xs">
            <SelectValue placeholder="All agents" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All agents</SelectItem>
            {(summary?.available_agents ?? []).map((a) => (
              <SelectItem key={a} value={a}>
                {a}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={model}
          onValueChange={(v) => {
            setModel(v);
            resetPages();
          }}
        >
          <SelectTrigger className="h-8 w-56 text-xs">
            <SelectValue placeholder="All models" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All models</SelectItem>
            {(summary?.available_models ?? []).map((m) => (
              <SelectItem key={m} value={m}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          Failed to load observability metrics: {error}
        </p>
      )}

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="llm">LLM Analytics</TabsTrigger>
          <TabsTrigger value="tools">Tools</TabsTrigger>
          <TabsTrigger value="mcp">MCP</TabsTrigger>
          <TabsTrigger value="traces">Trace Explorer</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>

        {/* TAB 1: OVERVIEW */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <BrainIcon className="size-3.5" /> LLM Calls
                </CardDescription>
                <CardTitle className="text-2xl tabular-nums">{kpis?.llm_calls ?? 0}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Error rate {kpis?.llm_error_rate ?? 0}% ({kpis?.llm_errors ?? 0} failed)
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <ActivityIcon className="size-3.5" /> Tokens (In / Out)
                </CardDescription>
                <CardTitle className="text-2xl tabular-nums">
                  {fmtTokens(kpis?.input_tokens ?? 0)} / {fmtTokens(kpis?.output_tokens ?? 0)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Cache {kpis?.cache_hit_rate ?? 0}% · Est. cost {fmtCost(kpis?.estimated_cost)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <ClockIcon className="size-3.5" /> Latency (Avg / P95)
                </CardDescription>
                <CardTitle className="text-2xl tabular-nums">{fmtLatency(kpis?.avg_latency_ms ?? 0)}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                P50 {fmtLatency(kpis?.p50_latency_ms ?? 0)} · P95 {fmtLatency(kpis?.p95_latency_ms ?? 0)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <WrenchIcon className="size-3.5" /> Tool &amp; MCP Calls
                </CardDescription>
                <CardTitle className="text-2xl tabular-nums">
                  {(kpis?.tool_calls ?? 0) + (kpis?.mcp_calls ?? 0)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Local {kpis?.tool_calls ?? 0} · MCP {kpis?.mcp_calls ?? 0} · Skills {kpis?.skill_loads ?? 0}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <ShieldAlertIcon className="size-3.5" /> Guardrail Blocks
                </CardDescription>
                <CardTitle className="text-2xl tabular-nums text-destructive">{kpis?.guardrail_blocks ?? 0}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Allowed {kpis?.guardrail_allows ?? 0}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <BotIcon className="size-3.5" /> Tasks
                </CardDescription>
                <CardTitle className="text-2xl tabular-nums">{kpis?.total_tasks ?? 0}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                <Link href="/system/guardrail-audit" className="text-primary hover:underline">
                  Guardrail Audit →
                </Link>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Token Volume Trend</CardTitle>
                <CardDescription>Input, cache read, and output tokens over the selected window.</CardDescription>
              </CardHeader>
              <CardContent>
                {summary && summary.timeseries.length > 0 ? (
                  <ChartContainer config={tokenChartConfig} className="h-56 w-full">
                    <BarChart data={summary.timeseries}>
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="bucket" tickLine={false} axisLine={false} tickMargin={8} fontSize={11} />
                      <YAxis tickFormatter={(v) => fmtTokens(Number(v))} tickLine={false} axisLine={false} fontSize={11} width={48} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar dataKey="input_tokens" fill="var(--color-input_tokens)" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="cache_read_tokens" fill="var(--color-cache_read_tokens)" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="output_tokens" fill="var(--color-output_tokens)" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ChartContainer>
                ) : (
                  <p className="py-12 text-center text-sm text-muted-foreground">No token telemetry in this range.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Execution Activity Trend</CardTitle>
                <CardDescription>LLM calls, tool/MCP executions, and guardrail blocks.</CardDescription>
              </CardHeader>
              <CardContent>
                {summary && summary.timeseries.length > 0 ? (
                  <ChartContainer config={callChartConfig} className="h-56 w-full">
                    <BarChart data={summary.timeseries}>
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="bucket" tickLine={false} axisLine={false} tickMargin={8} fontSize={11} />
                      <YAxis tickLine={false} axisLine={false} fontSize={11} width={40} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar dataKey="llm_calls" fill="var(--color-llm_calls)" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="tool_calls" fill="var(--color-tool_calls)" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="blocks" fill="var(--color-blocks)" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ChartContainer>
                ) : (
                  <p className="py-12 text-center text-sm text-muted-foreground">No execution activity in this range.</p>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Activity by Agent</CardTitle>
                <CardDescription>LLM calls, tool/MCP usage, guardrail blocks, and tokens per agent lane.</CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Agent</TableHead>
                      <TableHead className="text-right">LLM</TableHead>
                      <TableHead className="text-right">Tools</TableHead>
                      <TableHead className="text-right">MCP</TableHead>
                      <TableHead className="text-right">Blocks</TableHead>
                      <TableHead className="text-right">Tokens (In/Out)</TableHead>
                      <TableHead className="text-right">Avg Lat</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!summary || summary.by_agent.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="py-6 text-center text-sm text-muted-foreground">
                          No agent activity recorded.
                        </TableCell>
                      </TableRow>
                    ) : (
                      summary.by_agent.map((row) => (
                        <TableRow key={row.agent}>
                          <TableCell className="font-mono text-xs font-medium">{row.agent}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.llm_calls}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.tool_calls}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{row.mcp_calls}</TableCell>
                          <TableCell className={cn("text-right text-xs tabular-nums", row.blocks > 0 && "font-medium text-destructive")}>
                            {row.blocks}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">
                            {fmtTokens(row.input_tokens)} / {fmtTokens(row.output_tokens)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">{fmtLatency(row.avg_latency_ms)}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Usage by Model</CardTitle>
                <CardDescription>Latency percentiles, error rate, and cache efficiency per model profile.</CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Model</TableHead>
                      <TableHead className="text-right">Calls</TableHead>
                      <TableHead className="text-right">Avg / P95</TableHead>
                      <TableHead className="text-right">Cache Hit</TableHead>
                      <TableHead className="text-right">Errors</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!summary || summary.by_model.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="py-6 text-center text-sm text-muted-foreground">
                          No LLM calls recorded.
                        </TableCell>
                      </TableRow>
                    ) : (
                      summary.by_model.map((m) => (
                        <TableRow key={`${m.model}:${m.profile_name}`}>
                          <TableCell className="max-w-52">
                            <div className="truncate font-mono text-xs font-medium" title={m.model}>
                              {m.model}
                            </div>
                            <div className="truncate text-[11px] text-muted-foreground">{m.profile_name}</div>
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{m.calls}</TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">
                            {fmtLatency(m.avg_latency_ms)} / {fmtLatency(m.p95_latency_ms)}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{m.cache_hit_rate}%</TableCell>
                          <TableCell className={cn("text-right text-xs tabular-nums", m.errors > 0 && "text-destructive")}>
                            {m.errors} ({m.error_rate}%)
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* TAB 2: LLM ANALYTICS */}
        <TabsContent value="llm" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Model Performance Breakdown</CardTitle>
              <CardDescription>Aggregated from persistent llm_usage telemetry.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Model</TableHead>
                    <TableHead>Profile</TableHead>
                    <TableHead className="text-right">Calls</TableHead>
                    <TableHead className="text-right">Error Rate</TableHead>
                    <TableHead className="text-right">Avg</TableHead>
                    <TableHead className="text-right">P50</TableHead>
                    <TableHead className="text-right">P95</TableHead>
                    <TableHead className="text-right">Input</TableHead>
                    <TableHead className="text-right">Output</TableHead>
                    <TableHead className="text-right">Cache Hit</TableHead>
                    <TableHead className="text-right">Est. Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!summary || summary.by_model.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={11} className="py-8 text-center text-sm text-muted-foreground">
                        No LLM telemetry in this range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    summary.by_model.map((m) => (
                      <TableRow key={`${m.model}:${m.profile_name}`}>
                        <TableCell className="font-mono text-xs font-medium">{m.model}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{m.profile_name}</TableCell>
                        <TableCell className="text-right text-xs tabular-nums">{m.calls}</TableCell>
                        <TableCell className={cn("text-right text-xs tabular-nums", m.errors > 0 && "text-destructive")}>
                          {m.error_rate}% ({m.errors})
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">{fmtLatency(m.avg_latency_ms)}</TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">{fmtLatency(m.p50_latency_ms)}</TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">{fmtLatency(m.p95_latency_ms)}</TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">{fmtTokens(m.input_tokens)}</TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">{fmtTokens(m.output_tokens)}</TableCell>
                        <TableCell className="text-right text-xs tabular-nums">{m.cache_hit_rate}%</TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                          {fmtCost(m.estimated_cost)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent LLM Calls</CardTitle>
              <CardDescription>Newest-first call ledger (no raw prompts or secrets stored here).</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>Task</TableHead>
                      <TableHead>Agent</TableHead>
                      <TableHead>Model</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Latency</TableHead>
                      <TableHead className="text-right">Input</TableHead>
                      <TableHead className="text-right">Output</TableHead>
                      <TableHead className="text-right">Cache Read</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!llmPage || llmPage.items.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="py-8 text-center text-sm text-muted-foreground">
                          {loadingLlm ? "Loading LLM calls…" : "No LLM calls found."}
                        </TableCell>
                      </TableRow>
                    ) : (
                      llmPage.items.map((c) => (
                        <TableRow key={c.id}>
                          <TableCell className="whitespace-nowrap font-mono text-xs">{fmtTimestamp(c.ts)}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {c.task_id ? (
                              <Link href={`/function/tasks/detail?id=${c.task_id}`} className="text-primary hover:underline">
                                #{c.task_id}
                              </Link>
                            ) : (
                              "Chat"
                            )}
                          </TableCell>
                          <TableCell className="text-xs">{c.worker || "chat/other"}</TableCell>
                          <TableCell className="max-w-48 truncate font-mono text-xs" title={`${c.model} (${c.profile_name})`}>
                            {c.model}
                          </TableCell>
                          <TableCell>
                            <Badge variant={c.status === "ok" ? "outline" : "destructive"} className="text-[11px] uppercase">
                              {c.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">{fmtLatency(c.latency_ms)}</TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">{fmtTokens(c.input_tokens)}</TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">{fmtTokens(c.output_tokens)}</TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">{fmtTokens(c.cache_read)}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Page {llmPageIdx + 1} of {llmTotalPages} ({llmPage?.total ?? 0} total)
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={llmPageIdx === 0 || loadingLlm} onClick={() => setLlmPageIdx((p) => Math.max(0, p - 1))}>
                    Previous
                  </Button>
                  <Button size="sm" variant="outline" disabled={llmPageIdx + 1 >= llmTotalPages || loadingLlm} onClick={() => setLlmPageIdx((p) => p + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: LOCAL TOOLS */}
        <TabsContent value="tools" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Local Tool Usage Summary</CardTitle>
              <CardDescription>Aggregated built-in and local tool invocations with guardrail outcomes.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tool</TableHead>
                    <TableHead className="text-right">Calls</TableHead>
                    <TableHead className="text-right">Allowed</TableHead>
                    <TableHead className="text-right">Blocked</TableHead>
                    <TableHead className="text-right">Last Seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {localToolSummary.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                        No local tool calls recorded in this range.
                      </TableCell>
                    </TableRow>
                  ) : (
                    localToolSummary.map((t) => (
                      <TableRow key={t.tool_name}>
                        <TableCell className="font-mono text-xs font-medium">{t.tool_name}</TableCell>
                        <TableCell className="text-right text-xs tabular-nums">{t.calls}</TableCell>
                        <TableCell className="text-right text-xs tabular-nums">{t.allows}</TableCell>
                        <TableCell className={cn("text-right text-xs tabular-nums", t.blocks > 0 && "font-medium text-destructive")}>
                          {t.blocks}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">{fmtTimestamp(t.last_seen)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Local Tool Executions</CardTitle>
              <CardDescription>Click any row to inspect the redacted command or input detail.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="relative min-w-48 sm:max-w-sm">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="h-8 pl-8 text-xs"
                  placeholder="Search tool, target, command, or reason…"
                  value={toolQuery}
                  onChange={(e) => {
                    setToolQuery(e.target.value);
                    setToolPageIdx(0);
                  }}
                />
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8 px-2" aria-label="Expand" />
                      <TableHead>Time</TableHead>
                      <TableHead>Task</TableHead>
                      <TableHead>Agent</TableHead>
                      <TableHead>Tool</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Target</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!toolPage || toolPage.items.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                          {loadingTools ? "Loading executions…" : "No local tool executions found."}
                        </TableCell>
                      </TableRow>
                    ) : (
                      toolPage.items.map((row) => {
                        const expanded = expandedToolIds.has(row.id);
                        const cmd = typeof row.detail?.command === "string" ? row.detail.command : "";
                        const url = typeof row.detail?.url === "string" ? row.detail.url : "";
                        const fp = typeof row.detail?.file_path === "string" ? row.detail.file_path : "";
                        const inp = typeof row.detail?.input === "string" ? row.detail.input : "";
                        const previewText = cmd || url || fp || inp;
                        return (
                          <React.Fragment key={row.id}>
                            <TableRow
                              role="button"
                              tabIndex={0}
                              aria-expanded={expanded}
                              onClick={() => toggleToolRow(row.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  toggleToolRow(row.id);
                                }
                              }}
                              className={cn(
                                "cursor-pointer select-none",
                                row.action === "block" && "bg-destructive/5 hover:bg-destructive/10",
                              )}
                            >
                              <TableCell className="w-8 px-2">
                                <ChevronRightIcon
                                  className={cn("size-4 text-muted-foreground transition-transform", expanded && "rotate-90")}
                                />
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-xs">{fmtTimestamp(row.ts)}</TableCell>
                              <TableCell className="font-mono text-xs">
                                {row.task_id > 0 ? (
                                  <Link
                                    href={`/function/tasks/detail?id=${row.task_id}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-primary hover:underline"
                                  >
                                    #{row.task_id}
                                  </Link>
                                ) : (
                                  "Global"
                                )}
                              </TableCell>
                              <TableCell className="text-xs">{row.agent_lane || "—"}</TableCell>
                              <TableCell className="font-mono text-xs">{row.tool_name || "—"}</TableCell>
                              <TableCell>
                                <Badge variant={row.action === "block" ? "destructive" : "outline"} className="text-[11px] uppercase">
                                  {row.action}
                                </Badge>
                              </TableCell>
                              <TableCell className="max-w-64 truncate font-mono text-xs" title={row.target}>
                                {row.target || "—"}
                              </TableCell>
                            </TableRow>
                            {expanded && (
                              <TableRow className="hover:bg-transparent">
                                <TableCell colSpan={7} className="p-0">
                                  <div className="sticky left-0 w-full max-w-[calc(100vw-4rem)] space-y-2 bg-muted/30 px-4 py-3 text-xs md:max-w-[calc(100vw-22rem)]">
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
                                      <span>
                                        <strong className="font-medium text-foreground">Rule:</strong>{" "}
                                        <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">{row.rule_id}</code>
                                      </span>
                                      <span>
                                        <strong className="font-medium text-foreground">Reason:</strong> {row.reason}
                                      </span>
                                    </div>
                                    {previewText ? (
                                      <pre className="max-h-48 overflow-auto rounded-md border bg-background p-2 font-mono text-xs whitespace-pre-wrap break-all">
                                        {previewText}
                                      </pre>
                                    ) : (
                                      <p className="italic text-muted-foreground">No additional command/input detail recorded.</p>
                                    )}
                                  </div>
                                </TableCell>
                              </TableRow>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Page {toolPageIdx + 1} of {toolTotalPages} ({toolPage?.total ?? 0} total)
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={toolPageIdx === 0 || loadingTools} onClick={() => setToolPageIdx((p) => Math.max(0, p - 1))}>
                    Previous
                  </Button>
                  <Button size="sm" variant="outline" disabled={toolPageIdx + 1 >= toolTotalPages || loadingTools} onClick={() => setToolPageIdx((p) => p + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: MCP */}
        <TabsContent value="mcp" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">MCP Server &amp; Tool Summary</CardTitle>
              <CardDescription>Aggregated MCP server invocations with guardrail allow/block outcomes.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>MCP Server</TableHead>
                    <TableHead>Tool</TableHead>
                    <TableHead className="text-right">Calls</TableHead>
                    <TableHead className="text-right">Allowed</TableHead>
                    <TableHead className="text-right">Blocked</TableHead>
                    <TableHead className="text-right">Last Seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {mcpToolSummary.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                        No MCP calls recorded in this range. Connect an MCP server under Configuration &gt; MCP to observe calls here.
                      </TableCell>
                    </TableRow>
                  ) : (
                    mcpToolSummary.map((t) => {
                      const parts = t.tool_name.startsWith("mcp__") ? t.tool_name.slice(5).split("__") : [];
                      const serverName = parts[0] || "—";
                      const shortTool = parts.length > 1 ? parts.slice(1).join("__") : t.tool_name;
                      return (
                        <TableRow key={t.tool_name}>
                          <TableCell className="font-mono text-xs font-medium">{serverName}</TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">{shortTool}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{t.calls}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">{t.allows}</TableCell>
                          <TableCell className={cn("text-right text-xs tabular-nums", t.blocks > 0 && "font-medium text-destructive")}>
                            {t.blocks}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">{fmtTimestamp(t.last_seen)}</TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent MCP Executions</CardTitle>
              <CardDescription>Click any row to inspect redacted MCP call parameters and guardrail details.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="relative min-w-48 sm:max-w-sm">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="h-8 pl-8 text-xs"
                  placeholder="Search MCP server, tool, target, or reason…"
                  value={mcpQuery}
                  onChange={(e) => {
                    setMcpQuery(e.target.value);
                    setMcpPageIdx(0);
                  }}
                />
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8 px-2" aria-label="Expand" />
                      <TableHead>Time</TableHead>
                      <TableHead>Task</TableHead>
                      <TableHead>Agent</TableHead>
                      <TableHead>MCP Server</TableHead>
                      <TableHead>Tool</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Target</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!mcpPage || mcpPage.items.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                          {loadingMcp ? "Loading MCP executions…" : "No MCP executions found."}
                        </TableCell>
                      </TableRow>
                    ) : (
                      mcpPage.items.map((row) => {
                        const expanded = expandedMcpIds.has(row.id);
                        const parts = row.tool_name.startsWith("mcp__") ? row.tool_name.slice(5).split("__") : [];
                        const serverName =
                          (typeof row.detail?.mcp_server === "string" && row.detail.mcp_server) || parts[0] || "—";
                        const shortTool = parts.length > 1 ? parts.slice(1).join("__") : row.tool_name;
                        const inp = typeof row.detail?.input === "string" ? row.detail.input : "";
                        const url = typeof row.detail?.url === "string" ? row.detail.url : "";
                        const previewText = inp || url;
                        return (
                          <React.Fragment key={row.id}>
                            <TableRow
                              role="button"
                              tabIndex={0}
                              aria-expanded={expanded}
                              onClick={() => toggleMcpRow(row.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  toggleMcpRow(row.id);
                                }
                              }}
                              className={cn(
                                "cursor-pointer select-none",
                                row.action === "block" && "bg-destructive/5 hover:bg-destructive/10",
                              )}
                            >
                              <TableCell className="w-8 px-2">
                                <ChevronRightIcon
                                  className={cn("size-4 text-muted-foreground transition-transform", expanded && "rotate-90")}
                                />
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-xs">{fmtTimestamp(row.ts)}</TableCell>
                              <TableCell className="font-mono text-xs">
                                {row.task_id > 0 ? (
                                  <Link
                                    href={`/function/tasks/detail?id=${row.task_id}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-primary hover:underline"
                                  >
                                    #{row.task_id}
                                  </Link>
                                ) : (
                                  "Global"
                                )}
                              </TableCell>
                              <TableCell className="text-xs">{row.agent_lane || "—"}</TableCell>
                              <TableCell className="font-mono text-xs font-medium">{serverName}</TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">{shortTool || "—"}</TableCell>
                              <TableCell>
                                <Badge variant={row.action === "block" ? "destructive" : "outline"} className="text-[11px] uppercase">
                                  {row.action}
                                </Badge>
                              </TableCell>
                              <TableCell className="max-w-64 truncate font-mono text-xs" title={row.target}>
                                {row.target || "—"}
                              </TableCell>
                            </TableRow>
                            {expanded && (
                              <TableRow className="hover:bg-transparent">
                                <TableCell colSpan={8} className="p-0">
                                  <div className="sticky left-0 w-full max-w-[calc(100vw-4rem)] space-y-2 bg-muted/30 px-4 py-3 text-xs md:max-w-[calc(100vw-22rem)]">
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
                                      <span>
                                        <strong className="font-medium text-foreground">Rule:</strong>{" "}
                                        <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">{row.rule_id}</code>
                                      </span>
                                      <span>
                                        <strong className="font-medium text-foreground">Reason:</strong> {row.reason}
                                      </span>
                                    </div>
                                    {previewText ? (
                                      <pre className="max-h-48 overflow-auto rounded-md border bg-background p-2 font-mono text-xs whitespace-pre-wrap break-all">
                                        {previewText}
                                      </pre>
                                    ) : (
                                      <p className="italic text-muted-foreground">No additional MCP input detail recorded.</p>
                                    )}
                                  </div>
                                </TableCell>
                              </TableRow>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Page {mcpPageIdx + 1} of {mcpTotalPages} ({mcpPage?.total ?? 0} total)
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={mcpPageIdx === 0 || loadingMcp} onClick={() => setMcpPageIdx((p) => Math.max(0, p - 1))}>
                    Previous
                  </Button>
                  <Button size="sm" variant="outline" disabled={mcpPageIdx + 1 >= mcpTotalPages || loadingMcp} onClick={() => setMcpPageIdx((p) => p + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: TRACE EXPLORER */}
        <TabsContent value="traces" className="space-y-4">
          <TraceExplorerTab range={range} taskId={taskId} agent={agent} refreshKey={traceRefreshKey} />
        </TabsContent>

        {/* TAB 5: SETTINGS */}
        <TabsContent value="settings" className="space-y-4">
          <ObservabilitySettingsTab
            onSettingsUpdated={(cfg) => setAutoRefreshSec(cfg.auto_refresh_sec || 0)}
            onPricingUpdated={() => void loadSummary()}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

"use client";

import * as React from "react";
import Link from "next/link";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  SearchIcon,
  ShieldAlertIcon,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useTr } from "@/lib/i18n";
import type { ObsSpan, ObsTraceDetail, ObsTraceSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

interface TraceExplorerTabProps {
  range: string;
  taskId: string;
  agent: string;
  refreshKey: number;
}

const MAX_VISIBLE_ROWS = 250;

const KIND_FILTERS = [
  { value: "all", label: "All" },
  { value: "agent", label: "Agent" },
  { value: "llm", label: "LLM" },
  { value: "tool", label: "Tool / MCP" },
  { value: "skill", label: "Skill" },
  { value: "guardrail", label: "Guardrail" },
] as const;

type KindFilter = (typeof KIND_FILTERS)[number]["value"];

interface TreeRow {
  span: ObsSpan;
  depth: number;
  hasChildren: boolean;
  childCount: number;
}

function fmtDuration(ms: number): string {
  if (ms <= 0) return "<1ms";
  if (ms >= 60_000) {
    const m = Math.floor(ms / 60_000);
    const s = ((ms % 60_000) / 1000).toFixed(1);
    return `${m}m ${s}s`;
  }
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${ms}ms`;
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return String(n);
}

function fmtTimestamp(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString("sv-SE", { hour12: false });
}

function barColorClass(span: ObsSpan): string {
  if (span.status === "error") return "bg-destructive/85";
  if (span.status === "blocked" || span.kind === "guardrail") return "bg-amber-500/90";
  switch (span.kind) {
    case "task":
      return "bg-slate-600/85 dark:bg-slate-400/80";
    case "agent":
      return "bg-blue-500/85";
    case "llm":
      return "bg-violet-500/85";
    case "mcp":
      return "bg-cyan-500/85";
    case "skill":
      return "bg-yellow-500/85";
    default:
      return "bg-emerald-500/85";
  }
}

function kindBadgeClass(kind: string): string {
  switch (kind) {
    case "task":
      return "border-slate-500/40 text-slate-600 dark:text-slate-300";
    case "agent":
      return "border-blue-500/40 text-blue-600 dark:text-blue-400";
    case "llm":
      return "border-violet-500/40 text-violet-600 dark:text-violet-400";
    case "mcp":
      return "border-cyan-500/40 text-cyan-600 dark:text-cyan-400";
    case "skill":
      return "border-yellow-500/40 text-yellow-700 dark:text-yellow-400";
    case "guardrail":
      return "border-amber-500/40 text-amber-700 dark:text-amber-400";
    default:
      return "border-emerald-500/40 text-emerald-600 dark:text-emerald-400";
  }
}

function matchesKindFilter(span: ObsSpan, filter: KindFilter): boolean {
  if (filter === "all") return true;
  if (filter === "tool") return span.kind === "tool" || span.kind === "mcp";
  return span.kind === filter;
}

function buildTreeRows(spans: ObsSpan[], collapsed: Set<string>, filter: KindFilter): TreeRow[] {
  const byId = new Map<string, ObsSpan>();
  const childrenMap = new Map<string, ObsSpan[]>();
  for (const s of spans) {
    byId.set(s.span_id, s);
  }
  const roots: ObsSpan[] = [];
  for (const s of spans) {
    if (s.parent_span_id && byId.has(s.parent_span_id) && s.parent_span_id !== s.span_id) {
      const list = childrenMap.get(s.parent_span_id);
      if (list) list.push(s);
      else childrenMap.set(s.parent_span_id, [s]);
    } else {
      roots.push(s);
    }
  }

  // Keep ancestors visible when filtering by a child kind so hierarchy stays intact.
  const keepSet = new Set<string>();
  const visitFilter = (span: ObsSpan): boolean => {
    const kids = childrenMap.get(span.span_id) ?? [];
    let anyChild = false;
    for (const k of kids) {
      if (visitFilter(k)) anyChild = true;
    }
    const ok = matchesKindFilter(span, filter) || anyChild;
    if (ok) keepSet.add(span.span_id);
    return ok;
  };
  for (const r of roots) visitFilter(r);

  const out: TreeRow[] = [];
  const walk = (span: ObsSpan, depth: number) => {
    if (!keepSet.has(span.span_id)) return;
    const kids = (childrenMap.get(span.span_id) ?? []).filter((k) => keepSet.has(k.span_id));
    out.push({
      span,
      depth,
      hasChildren: kids.length > 0,
      childCount: kids.length,
    });
    if (collapsed.has(span.span_id)) return;
    for (const k of kids) {
      walk(k, Math.min(depth + 1, 6));
    }
  };
  for (const r of roots) walk(r, 0);
  return out;
}

export function TraceExplorerTab({ range, taskId, agent, refreshKey }: TraceExplorerTabProps) {
  const tr = useTr();
  const [query, setQuery] = React.useState("");
  const [traces, setTraces] = React.useState<ObsTraceSummary[]>([]);
  const [loadingList, setLoadingList] = React.useState(true);
  const [selectedTraceId, setSelectedTraceId] = React.useState<string>("");
  const [detail, setDetail] = React.useState<ObsTraceDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = React.useState(false);
  const [selectedSpan, setSelectedSpan] = React.useState<ObsSpan | null>(null);
  const [kindFilter, setKindFilter] = React.useState<KindFilter>("all");
  const [collapsed, setCollapsed] = React.useState<Set<string>>(() => new Set());
  const [showAllRows, setShowAllRows] = React.useState(false);

  const loadTraces = React.useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await api.observabilityTraces({
        range,
        task_id: taskId,
        agent,
        q: query,
        limit: 40,
      });
      setTraces(res.items ?? []);
      setSelectedTraceId((prev) => {
        if (prev && (res.items ?? []).some((t) => t.trace_id === prev)) return prev;
        return res.items?.[0]?.trace_id ?? "";
      });
    } catch {
      setTraces([]);
    } finally {
      setLoadingList(false);
    }
  }, [range, taskId, agent, query]);

  React.useEffect(() => {
    void loadTraces();
  }, [loadTraces, refreshKey]);

  React.useEffect(() => {
    if (!selectedTraceId) {
      setDetail(null);
      setSelectedSpan(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    setShowAllRows(false);
    setCollapsed(new Set());
    api
      .observabilityTraceDetail(selectedTraceId)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setSelectedSpan(res.spans?.[0] ?? null);
      })
      .catch(() => {
        if (!cancelled) {
          setDetail(null);
          setSelectedSpan(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedTraceId, refreshKey]);

  const rows = React.useMemo(
    () => (detail ? buildTreeRows(detail.spans ?? [], collapsed, kindFilter) : []),
    [detail, collapsed, kindFilter],
  );

  const visibleRows = showAllRows ? rows : rows.slice(0, MAX_VISIBLE_ROWS);

  const { traceStartMs, traceTotalMs } = React.useMemo(() => {
    if (!detail || !detail.spans?.length) {
      return { traceStartMs: 0, traceTotalMs: 1 };
    }
    let minStart = Date.parse(detail.trace.start_ts);
    let maxEnd = Date.parse(detail.trace.end_ts);
    for (const s of detail.spans) {
      const st = Date.parse(s.start_ts);
      const en = Date.parse(s.end_ts);
      if (!Number.isNaN(st) && (Number.isNaN(minStart) || st < minStart)) minStart = st;
      if (!Number.isNaN(en) && (Number.isNaN(maxEnd) || en > maxEnd)) maxEnd = en;
    }
    if (Number.isNaN(minStart)) minStart = 0;
    if (Number.isNaN(maxEnd) || maxEnd <= minStart) maxEnd = minStart + 1;
    return { traceStartMs: minStart, traceTotalMs: Math.max(1, maxEnd - minStart) };
  }, [detail]);

  const toggleCollapse = (spanId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(spanId)) next.delete(spanId);
      else next.add(spanId);
      return next;
    });
  };

  const exportTraceJson = () => {
    if (!detail) return;
    const payload = {
      schema: "artex.otel.trace.v1",
      exported_at: new Date().toISOString(),
      redacted: true,
      trace: detail.trace,
      spans: detail.spans,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `artex-trace-${detail.trace.trace_id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${a.download}`);
  };

  const copySpanAttrs = () => {
    if (!selectedSpan) return;
    void navigator.clipboard.writeText(JSON.stringify(selectedSpan.attrs ?? {}, null, 2));
    toast.success("Span attributes copied");
  };

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left column: Trace list */}
      <Card className="lg:col-span-4">
        <CardHeader className="space-y-2 pb-3">
          <div>
            <CardTitle className="text-sm font-medium">{tr("Traces", "Trace 목록")}</CardTitle>
            <CardDescription className="text-xs">
              {tr("Native OTel traces and reconstructed historical task timelines.", "네이티브 OTel Trace 및 기존 작업 타임라인")}
            </CardDescription>
          </div>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr("Search task, session, trace ID...", "작업, 세션, Trace ID 검색...")}
              className="h-8 pl-8 text-xs"
            />
          </div>
        </CardHeader>
        <CardContent className="max-h-[680px] space-y-2 overflow-y-auto pt-0">
          {loadingList ? (
            <p className="py-6 text-center text-xs text-muted-foreground">{tr("Loading traces...", "Trace 불러오는 중...")}</p>
          ) : traces.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              {tr("No traces found for the selected range and filters.", "선택한 기간과 필터에 해당하는 Trace가 없습니다.")}
            </p>
          ) : (
            traces.map((t) => {
              const active = t.trace_id === selectedTraceId;
              return (
                <button
                  key={t.trace_id}
                  type="button"
                  onClick={() => setSelectedTraceId(t.trace_id)}
                  className={cn(
                    "w-full rounded-md border p-2.5 text-left transition-colors hover:bg-muted/50",
                    active ? "border-primary bg-muted/60" : "border-border bg-background",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-1 text-xs font-medium text-foreground">
                      {t.task_id > 0 ? `#${t.task_id} · ${t.title}` : t.title}
                    </span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "shrink-0 px-1.5 py-0 text-[10px]",
                        t.source === "otel"
                          ? "border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                          : "text-muted-foreground",
                      )}
                    >
                      {t.source === "otel" ? "OTel" : "Reconstructed"}
                    </Badge>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Badge
                      variant={t.status === "error" ? "destructive" : "outline"}
                      className={cn(
                        "h-4 px-1.5 text-[10px]",
                        t.status === "blocked" && "border-amber-500/40 text-amber-700 dark:text-amber-400",
                      )}
                    >
                      {t.status}
                    </Badge>
                    <span className="tabular-nums">{fmtDuration(t.duration_ms)}</span>
                    <span>·</span>
                    <span className="tabular-nums">{t.span_count} spans</span>
                    {t.total_tokens > 0 && (
                      <>
                        <span>·</span>
                        <span className="tabular-nums">{fmtTokens(t.total_tokens)} tok</span>
                      </>
                    )}
                    {t.block_count > 0 && (
                      <>
                        <span>·</span>
                        <span className="text-amber-600 dark:text-amber-400 tabular-nums">{t.block_count} blk</span>
                      </>
                    )}
                  </div>
                  <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                    <span className="truncate">{t.trace_id}</span>
                    <span className="shrink-0">{fmtTimestamp(t.start_ts)}</span>
                  </div>
                </button>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Right column: Waterfall + Span Detail */}
      <div className="space-y-4 lg:col-span-8">
        <Card>
          <CardHeader className="space-y-3 pb-3">
            {detail ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="truncate text-sm font-semibold">
                        {detail.trace.task_id > 0
                          ? `Task #${detail.trace.task_id} · ${detail.trace.title}`
                          : detail.trace.title}
                      </CardTitle>
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px]",
                          detail.trace.source === "otel"
                            ? "border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                            : "text-muted-foreground",
                        )}
                      >
                        {detail.trace.source === "otel" ? "Native OTel" : "Reconstructed"}
                      </Badge>
                    </div>
                    <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
                      <span>trace_id: {detail.trace.trace_id}</span>
                      <span>duration: {fmtDuration(detail.trace.duration_ms)}</span>
                      <span>spans: {detail.spans.length}</span>
                      <span>tokens: {fmtTokens(detail.trace.total_tokens)}</span>
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {detail.trace.task_id > 0 && (
                      <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs">
                        <Link href={`/function/tasks/detail?id=${detail.trace.task_id}`}>
                          <ExternalLinkIcon className="size-3.5" />
                          Task #{detail.trace.task_id}
                        </Link>
                      </Button>
                    )}
                    <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs">
                      <Link href="/system/guardrail-audit">
                        <ShieldAlertIcon className="size-3.5" />
                        {tr("Audit", "감사")}
                      </Link>
                    </Button>
                    <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={exportTraceJson}>
                      <DownloadIcon className="size-3.5" />
                      {tr("Export JSON", "JSON 내보내기")}
                    </Button>
                  </div>
                </div>

                {/* Kind Filter Chips */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {KIND_FILTERS.map((f) => (
                    <Button
                      key={f.value}
                      size="sm"
                      variant={kindFilter === f.value ? "default" : "outline"}
                      className="h-6 px-2.5 text-[11px]"
                      onClick={() => setKindFilter(f.value)}
                    >
                      {f.label}
                    </Button>
                  ))}
                  <span className="ml-auto text-[11px] text-muted-foreground tabular-nums">
                    Showing {visibleRows.length} of {rows.length} spans
                  </span>
                </div>
              </>
            ) : (
              <div>
                <CardTitle className="text-sm font-medium">Trace Waterfall</CardTitle>
                <CardDescription className="text-xs">
                  Select a trace on the left to inspect its execution timeline.
                </CardDescription>
              </div>
            )}
          </CardHeader>

          <CardContent className="pt-0">
            {loadingDetail ? (
              <p className="py-12 text-center text-xs text-muted-foreground">Loading trace spans...</p>
            ) : !detail ? (
              <p className="py-12 text-center text-xs text-muted-foreground">No trace selected.</p>
            ) : (
              <div className="overflow-hidden rounded-md border">
                {/* Timeline header ruler */}
                <div className="grid grid-cols-12 border-b bg-muted/40 px-2 py-1.5 text-[10px] font-medium text-muted-foreground">
                  <div className="col-span-5 pr-2">Span Hierarchy</div>
                  <div className="col-span-7 flex justify-between font-mono">
                    <span>+0ms</span>
                    <span>+{fmtDuration(Math.round(traceTotalMs * 0.25))}</span>
                    <span>+{fmtDuration(Math.round(traceTotalMs * 0.5))}</span>
                    <span>+{fmtDuration(Math.round(traceTotalMs * 0.75))}</span>
                    <span>+{fmtDuration(traceTotalMs)}</span>
                  </div>
                </div>

                <div className="max-h-[420px] divide-y overflow-y-auto">
                  {visibleRows.map(({ span, depth, hasChildren, childCount }) => {
                    const st = Date.parse(span.start_ts);
                    const en = Date.parse(span.end_ts);
                    const offsetMs = Number.isNaN(st) ? 0 : Math.max(0, st - traceStartMs);
                    const spanDurMs = Number.isNaN(st) || Number.isNaN(en) ? span.duration_ms : Math.max(1, en - st);
                    const leftPct = Math.min(99.2, (offsetMs / traceTotalMs) * 100);
                    const widthPct = Math.min(100 - leftPct, Math.max(0.8, (spanDurMs / traceTotalMs) * 100));
                    const isSelected = selectedSpan?.span_id === span.span_id;
                    const isCollapsed = collapsed.has(span.span_id);

                    return (
                      <div
                        key={span.span_id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedSpan(span)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedSpan(span);
                          }
                        }}
                        className={cn(
                          "grid cursor-pointer grid-cols-12 items-center px-2 py-1.5 text-xs transition-colors hover:bg-muted/40",
                          isSelected && "bg-primary/10 hover:bg-primary/15",
                        )}
                      >
                        <div
                          className="col-span-5 flex min-w-0 items-center gap-1 pr-2"
                          style={{ paddingLeft: `${depth * 14}px` }}
                        >
                          {hasChildren ? (
                            <button
                              type="button"
                              aria-label={isCollapsed ? "Expand child spans" : "Collapse child spans"}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleCollapse(span.span_id);
                              }}
                              className="inline-flex size-4 shrink-0 items-center justify-center rounded hover:bg-muted"
                            >
                              {isCollapsed ? (
                                <ChevronRightIcon className="size-3 text-muted-foreground" />
                              ) : (
                                <ChevronDownIcon className="size-3 text-muted-foreground" />
                              )}
                            </button>
                          ) : (
                            <span className="inline-block size-4 shrink-0" />
                          )}
                          <Badge
                            variant="outline"
                            className={cn("h-4 shrink-0 px-1 text-[9px] uppercase", kindBadgeClass(span.kind))}
                          >
                            {span.kind}
                          </Badge>
                          <span className="truncate font-medium" title={span.name}>
                            {span.name}
                          </span>
                          {hasChildren && isCollapsed && (
                            <span className="shrink-0 text-[10px] text-muted-foreground">({childCount})</span>
                          )}
                        </div>

                        <div className="col-span-7 flex items-center gap-2">
                          <div className="relative h-4 flex-1 rounded bg-muted/40">
                            <div
                              className={cn("absolute top-0.5 bottom-0.5 rounded-sm", barColorClass(span))}
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            />
                          </div>
                          <span className="w-14 shrink-0 text-right font-mono text-[10px] text-muted-foreground tabular-nums">
                            {fmtDuration(span.duration_ms)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {rows.length > MAX_VISIBLE_ROWS && !showAllRows && (
                  <div className="border-t bg-muted/20 p-2 text-center">
                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setShowAllRows(true)}>
                      Show all {rows.length} spans
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Span Detail Inspector */}
        {selectedSpan && (
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className={cn("text-[10px] uppercase", kindBadgeClass(selectedSpan.kind))}>
                    {selectedSpan.kind}
                  </Badge>
                  <CardTitle className="truncate text-sm font-medium">{selectedSpan.name}</CardTitle>
                  <Badge
                    variant={selectedSpan.status === "error" ? "destructive" : "outline"}
                    className={cn(
                      "text-[10px]",
                      selectedSpan.status === "blocked" && "border-amber-500/40 text-amber-700 dark:text-amber-400",
                    )}
                  >
                    {selectedSpan.status}
                  </Badge>
                </div>
                <CardDescription className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px]">
                  <span>span: {selectedSpan.span_id}</span>
                  {selectedSpan.parent_span_id && <span>parent: {selectedSpan.parent_span_id}</span>}
                  <span>agent: {selectedSpan.agent_lane || "—"}</span>
                  <span>duration: {fmtDuration(selectedSpan.duration_ms)}</span>
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={copySpanAttrs}>
                <CopyIcon className="size-3.5" />
                Copy attrs
              </Button>
            </CardHeader>
            <CardContent className="space-y-3 pt-1">
              <div className="grid gap-2 rounded-md border bg-muted/20 p-2.5 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-[11px] text-muted-foreground">Start</span>
                  <div className="font-mono text-[11px]">{fmtTimestamp(selectedSpan.start_ts)}</div>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground">End</span>
                  <div className="font-mono text-[11px]">{fmtTimestamp(selectedSpan.end_ts)}</div>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground">Context</span>
                  <div className="font-mono text-[11px]">
                    {selectedSpan.task_id > 0 ? `Task #${selectedSpan.task_id}` : selectedSpan.session_id || "—"}
                    {selectedSpan.intent_id > 0 ? ` · Intent #${selectedSpan.intent_id}` : ""}
                  </div>
                </div>
              </div>

              {selectedSpan.attrs && Object.keys(selectedSpan.attrs).length > 0 ? (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b bg-muted/40 text-left text-[11px] text-muted-foreground">
                        <th className="w-60 px-2.5 py-1.5 font-medium">Attribute (OTel / artex.*)</th>
                        <th className="px-2.5 py-1.5 font-medium">Value (redacted)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y font-mono text-[11px]">
                      {Object.entries(selectedSpan.attrs).map(([k, v]) => (
                        <tr key={k}>
                          <td className="px-2.5 py-1.5 align-top text-muted-foreground">{k}</td>
                          <td className="px-2.5 py-1.5 align-top whitespace-pre-wrap break-all">
                            {typeof v === "string" ? v : JSON.stringify(v)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs italic text-muted-foreground">No additional attributes on this span.</p>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

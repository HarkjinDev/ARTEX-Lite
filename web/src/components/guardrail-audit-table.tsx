"use client";

import * as React from "react";
import Link from "next/link";
import { CheckIcon, ChevronRightIcon, CopyIcon, ExternalLinkIcon, RefreshCwIcon, SearchIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import type { GuardrailAuditEntry, GuardrailAuditPage } from "@/lib/types";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;

function formatTimestamp(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString("sv-SE", { hour12: false });
}

function actionBadgeVariant(action: string): "destructive" | "outline" | "secondary" {
  if (action === "block") return "destructive";
  if (action === "event") return "secondary";
  return "outline";
}

function strField(detail: Record<string, unknown> | undefined, key: string): string {
  const v = detail?.[key];
  return typeof v === "string" && v.trim() !== "" ? v : "";
}

function strListField(detail: Record<string, unknown> | undefined, key: string): string[] {
  const v = detail?.[key];
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string" && x.trim() !== "");
}

function numField(detail: Record<string, unknown> | undefined, key: string): number {
  const v = detail?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function CopyCodeBlock({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = React.useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore clipboard failures */
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
        <Button type="button" size="xs" variant="ghost" className="h-6 px-1.5 text-xs" onClick={() => void copy()}>
          {copied ? <CheckIcon className="size-3 text-emerald-600" /> : <CopyIcon className="size-3" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="max-h-60 overflow-auto rounded-md border bg-background p-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">
        {value}
      </pre>
    </div>
  );
}

function AuditDetailPanel({ row, fixedTaskId }: { row: GuardrailAuditEntry; fixedTaskId?: string }) {
  const detail = row.detail && typeof row.detail === "object" ? row.detail : undefined;
  const keys = detail ? Object.keys(detail) : [];
  const command = strField(detail, "command");
  const filePath = strField(detail, "file_path");
  const url = strField(detail, "url");
  const rawInput = strField(detail, "input");
  const matchedSnippet = strField(detail, "matched_snippet");
  const sessionId = strField(detail, "session_id");
  const intentId = numField(detail, "intent_id");
  const mcpServer = strField(detail, "mcp_server");
  const extractedTargets = strListField(detail, "extracted_targets");

  const knownKeys = new Set([
    "command",
    "file_path",
    "url",
    "input",
    "matched_snippet",
    "session_id",
    "intent_id",
    "mcp_server",
    "extracted_targets",
  ]);
  const extraEntries = detail
    ? Object.fromEntries(Object.entries(detail).filter(([k]) => !knownKeys.has(k)))
    : {};
  const hasExtraJson = Object.keys(extraEntries).length > 0;
  const hasAnyStructured =
    !!command ||
    !!filePath ||
    !!url ||
    !!rawInput ||
    !!matchedSnippet ||
    extractedTargets.length > 0 ||
    hasExtraJson;

  return (
    <div className="sticky left-0 w-full max-w-[calc(100vw-4rem)] space-y-3 bg-muted/30 px-4 py-3 text-xs md:max-w-[calc(100vw-22rem)]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-muted-foreground">
        <span>
          <strong className="font-medium text-foreground">Event:</strong> #{row.id}
        </span>
        {!fixedTaskId && row.task_id > 0 && (
          <Link
            href={`/function/tasks/detail?id=${row.task_id}`}
            className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
          >
            Task #{row.task_id}
            <ExternalLinkIcon className="size-3" />
          </Link>
        )}
        {intentId > 0 && (
          <span>
            <strong className="font-medium text-foreground">Intent:</strong>{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">#{intentId}</code>
          </span>
        )}
        {sessionId && (
          <span>
            <strong className="font-medium text-foreground">Session:</strong>{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">{sessionId}</code>
          </span>
        )}
        {mcpServer && (
          <span>
            <strong className="font-medium text-foreground">MCP Server:</strong>{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">{mcpServer}</code>
          </span>
        )}
        <span>
          <strong className="font-medium text-foreground">Rule:</strong>{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">{row.rule_id || "—"}</code>
        </span>
      </div>

      {row.reason && (
        <div className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Reason</span>
          <p className="text-foreground leading-relaxed">{row.reason}</p>
        </div>
      )}

      {matchedSnippet && (
        <div className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-destructive">Matched Block Pattern</span>
          <pre className="overflow-x-auto rounded-md border border-destructive/40 bg-destructive/5 p-2 font-mono text-xs text-destructive whitespace-pre-wrap break-all">
            {matchedSnippet}
          </pre>
        </div>
      )}

      {command && <CopyCodeBlock label="Command (redacted)" value={command} />}
      {filePath && <CopyCodeBlock label="File path" value={filePath} />}
      {url && <CopyCodeBlock label="URL" value={url} />}
      {rawInput && <CopyCodeBlock label="Tool input (redacted)" value={rawInput} />}

      {extractedTargets.length > 0 && (
        <div className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Extracted Network Targets
          </span>
          <div className="flex flex-wrap gap-1.5">
            {extractedTargets.map((t) => (
              <code key={t} className="rounded border bg-background px-1.5 py-0.5 font-mono text-[11px]">
                {t}
              </code>
            ))}
          </div>
        </div>
      )}

      {hasExtraJson && (
        <CopyCodeBlock
          label={row.category === "policy" ? "Policy snapshot" : "Additional detail"}
          value={JSON.stringify(extraEntries, null, 2)}
        />
      )}

      {!hasAnyStructured && keys.length === 0 && (
        <p className="text-muted-foreground italic">
          No additional command/input detail recorded for this event (captured before detailed audit logging was enabled).
        </p>
      )}
    </div>
  );
}

export function GuardrailAuditTable({ fixedTaskId }: { fixedTaskId?: string }) {
  const [taskIdInput, setTaskIdInput] = React.useState(fixedTaskId ?? "");
  const [category, setCategory] = React.useState("all");
  const [action, setAction] = React.useState("all");
  const [query, setQuery] = React.useState("");
  const [pageIndex, setPageIndex] = React.useState(0);
  const [data, setData] = React.useState<GuardrailAuditPage | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [expandedIds, setExpandedIds] = React.useState<Set<number>>(() => new Set());

  const effectiveTaskId = fixedTaskId ?? taskIdInput.trim();

  const load = React.useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.guardrailAudit({
        task_id: effectiveTaskId || undefined,
        category,
        action,
        q: query,
        limit: PAGE_SIZE,
        offset: pageIndex * PAGE_SIZE,
      });
      setData(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [effectiveTaskId, category, action, query, pageIndex]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const toggleRow = (id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectActionFilter = (targetAction: string) => {
    setAction((prev) => (prev === targetAction && targetAction !== "all" ? "all" : targetAction));
    setPageIndex(0);
  };

  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const colCount = fixedTaskId ? 9 : 10;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => selectActionFilter("all")}
          className="text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
        >
          <Card className={cn("transition-colors hover:border-primary/40", action === "all" && "border-primary/50")}>
            <CardHeader className="pb-2">
              <CardDescription>Total events</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{data?.total ?? 0}</CardTitle>
            </CardHeader>
          </Card>
        </button>
        <button
          type="button"
          onClick={() => selectActionFilter("block")}
          className="text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
        >
          <Card
            className={cn(
              "transition-colors hover:border-destructive/50",
              action === "block" && "border-destructive bg-destructive/5",
            )}
          >
            <CardHeader className="pb-2">
              <CardDescription>Blocked</CardDescription>
              <CardTitle className="text-2xl tabular-nums text-destructive">{data?.block_count ?? 0}</CardTitle>
            </CardHeader>
          </Card>
        </button>
        <button
          type="button"
          onClick={() => selectActionFilter("allow")}
          className="text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
        >
          <Card className={cn("transition-colors hover:border-primary/40", action === "allow" && "border-primary/50")}>
            <CardHeader className="pb-2">
              <CardDescription>Allowed</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{data?.allow_count ?? 0}</CardTitle>
            </CardHeader>
          </Card>
        </button>
        <button
          type="button"
          onClick={() => selectActionFilter("event")}
          className="text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
        >
          <Card className={cn("transition-colors hover:border-primary/40", action === "event" && "border-primary/50")}>
            <CardHeader className="pb-2">
              <CardDescription>Lifecycle & policy events</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{data?.event_count ?? 0}</CardTitle>
            </CardHeader>
          </Card>
        </button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Audit Ledger</CardTitle>
              <CardDescription>
                Click any row to inspect the redacted command, matched block pattern, extracted targets, and session
                context.
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
              <RefreshCwIcon className={loading ? "animate-spin" : undefined} />
              Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {!fixedTaskId && (
              <Input
                className="w-36 font-mono text-xs"
                placeholder="Task ID (all)"
                value={taskIdInput}
                onChange={(e) => {
                  setTaskIdInput(e.target.value);
                  setPageIndex(0);
                }}
              />
            )}
            <Select
              value={category}
              onValueChange={(v) => {
                setCategory(v);
                setPageIndex(0);
              }}
            >
              <SelectTrigger className="w-36">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                <SelectItem value="scope">scope</SelectItem>
                <SelectItem value="tool">tool</SelectItem>
                <SelectItem value="mcp">mcp</SelectItem>
                <SelectItem value="skill">skill</SelectItem>
                <SelectItem value="budget">budget</SelectItem>
                <SelectItem value="policy">policy</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={action}
              onValueChange={(v) => {
                setAction(v);
                setPageIndex(0);
              }}
            >
              <SelectTrigger className="w-32">
                <SelectValue placeholder="Action" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All actions</SelectItem>
                <SelectItem value="block">block</SelectItem>
                <SelectItem value="allow">allow</SelectItem>
                <SelectItem value="event">event</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative min-w-48 flex-1 sm:max-w-sm">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Search tool, rule, target, command, or reason…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPageIndex(0);
                }}
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-destructive">
              Failed to load audit log: {error}
            </p>
          )}

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 px-2" aria-label="Expand" />
                  <TableHead>Time</TableHead>
                  {!fixedTaskId && <TableHead>Task</TableHead>}
                  <TableHead>Lane</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Rule</TableHead>
                  <TableHead>Tool</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!data || data.items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={colCount} className="py-10 text-center text-sm text-muted-foreground">
                      {loading ? "Loading audit log…" : "No audit events recorded."}
                    </TableCell>
                  </TableRow>
                ) : (
                  data.items.map((row) => {
                    const expanded = expandedIds.has(row.id);
                    const isBlock = row.action === "block";
                    return (
                      <React.Fragment key={row.id}>
                        <TableRow
                          role="button"
                          tabIndex={0}
                          aria-expanded={expanded}
                          onClick={() => toggleRow(row.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              toggleRow(row.id);
                            }
                          }}
                          className={cn(
                            "cursor-pointer select-none",
                            isBlock && "bg-destructive/5 hover:bg-destructive/10",
                          )}
                        >
                          <TableCell className="w-8 px-2">
                            <ChevronRightIcon
                              className={cn(
                                "size-4 text-muted-foreground transition-transform",
                                expanded && "rotate-90",
                              )}
                            />
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-xs">
                            {formatTimestamp(row.ts)}
                          </TableCell>
                          {!fixedTaskId && (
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
                          )}
                          <TableCell className="text-xs">{row.agent_lane || "—"}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-mono text-[11px]">
                              {row.category}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={actionBadgeVariant(row.action)} className="uppercase text-[11px]">
                              {row.action}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs">{row.rule_id || "—"}</TableCell>
                          <TableCell className="font-mono text-xs">{row.tool_name || "—"}</TableCell>
                          <TableCell className="max-w-48 truncate font-mono text-xs" title={row.target}>
                            {row.target || "—"}
                          </TableCell>
                          <TableCell className="max-w-sm whitespace-normal break-words text-xs text-muted-foreground">
                            {row.reason || "—"}
                          </TableCell>
                        </TableRow>
                        {expanded && (
                          <TableRow className="hover:bg-transparent">
                            <TableCell colSpan={colCount} className="p-0">
                              <AuditDetailPanel row={row} fixedTaskId={fixedTaskId} />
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
              Page {pageIndex + 1} of {totalPages} ({total} total)
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={pageIndex === 0 || loading}
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={pageIndex + 1 >= totalPages || loading}
                onClick={() => setPageIndex((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

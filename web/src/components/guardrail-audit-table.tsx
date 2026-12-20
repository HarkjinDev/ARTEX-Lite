"use client";

import * as React from "react";
import Link from "next/link";
import { CheckIcon, ChevronRightIcon, CopyIcon, ExternalLinkIcon, RefreshCwIcon, SearchIcon } from "lucide-react";

import { InfoHint } from "@/components/info-hint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { useTr } from "@/lib/i18n";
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
  const tr = useTr();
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
          {copied ? tr("Copied", "복사됨") : tr("Copy", "복사")}
        </Button>
      </div>
      <pre className="max-h-60 overflow-auto rounded-md border bg-background p-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">
        {value}
      </pre>
    </div>
  );
}

function AuditDetailPanel({ row, fixedTaskId }: { row: GuardrailAuditEntry; fixedTaskId?: string }) {
  const tr = useTr();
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
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{tr("Reason", "사유")}</span>
          <p className="text-foreground leading-relaxed">{row.reason}</p>
        </div>
      )}

      {matchedSnippet && (
        <div className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-destructive">{tr("Matched Block Pattern", "일치한 차단 패턴")}</span>
          <pre className="overflow-x-auto rounded-md border border-destructive/40 bg-destructive/5 p-2 font-mono text-xs text-destructive whitespace-pre-wrap break-all">
            {matchedSnippet}
          </pre>
        </div>
      )}

      {command && <CopyCodeBlock label={tr("Command (redacted)", "명령어 (마스킹됨)")} value={command} />}
      {filePath && <CopyCodeBlock label={tr("File path", "파일 경로")} value={filePath} />}
      {url && <CopyCodeBlock label="URL" value={url} />}
      {rawInput && <CopyCodeBlock label={tr("Tool input (redacted)", "도구 입력 (마스킹됨)")} value={rawInput} />}

      {extractedTargets.length > 0 && (
        <div className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {tr("Extracted Network Targets", "추출된 네트워크 대상")}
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
          label={row.category === "policy" ? tr("Policy snapshot", "정책 스냅샷") : tr("Additional detail", "추가 상세 정보")}
          value={JSON.stringify(extraEntries, null, 2)}
        />
      )}

      {!hasAnyStructured && keys.length === 0 && (
        <p className="text-muted-foreground italic">
          {tr(
            "No additional command/input detail recorded for this event (captured before detailed audit logging was enabled).",
            "이 이벤트에 기록된 추가 명령어/입력 상세 정보가 없습니다.",
          )}
        </p>
      )}
    </div>
  );
}

export function GuardrailAuditTable({ fixedTaskId }: { fixedTaskId?: string }) {
  const tr = useTr();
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
              <CardDescription>{tr("Total events", "전체 이벤트")}</CardDescription>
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
              <CardDescription>{tr("Blocked", "차단됨")}</CardDescription>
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
              <CardDescription>{tr("Allowed", "허용됨")}</CardDescription>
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
              <CardDescription>{tr("Lifecycle & policy events", "수명주기 · 정책 이벤트")}</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{data?.event_count ?? 0}</CardTitle>
            </CardHeader>
          </Card>
        </button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              {tr("Audit Ledger", "감사 로그 원장")}
              <InfoHint
                text={tr(
                  "Click any row to inspect the redacted command, matched block pattern, extracted targets, and session context.",
                  "행을 클릭하면 마스킹된 명령어, 일치한 차단 패턴, 추출된 대상 및 세션 컨텍스트를 확인할 수 있습니다.",
                )}
              />
            </CardTitle>
            <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
              <RefreshCwIcon className={loading ? "animate-spin" : undefined} />
              {tr("Refresh", "새로고침")}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {!fixedTaskId && (
              <Input
                className="w-36 font-mono text-xs"
                placeholder={tr("Task ID (all)", "작업 ID (전체)")}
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
                <SelectValue placeholder={tr("Category", "분류")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr("All categories", "전체 분류")}</SelectItem>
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
                <SelectValue placeholder={tr("Action", "판정")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr("All actions", "전체 판정")}</SelectItem>
                <SelectItem value="block">block</SelectItem>
                <SelectItem value="allow">allow</SelectItem>
                <SelectItem value="event">event</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative min-w-48 flex-1 sm:max-w-sm">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder={tr("Search tool, rule, target, command, or reason…", "도구, 규칙, 대상, 명령어 또는 사유 검색…")}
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
              {tr("Failed to load audit log:", "감사 로그 로드 실패:")} {error}
            </p>
          )}

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 px-2" aria-label="Expand" />
                  <TableHead>{tr("Time", "시각")}</TableHead>
                  {!fixedTaskId && <TableHead>{tr("Task", "작업")}</TableHead>}
                  <TableHead>{tr("Lane", "Agent")}</TableHead>
                  <TableHead>{tr("Category", "분류")}</TableHead>
                  <TableHead>{tr("Action", "판정")}</TableHead>
                  <TableHead>{tr("Rule", "규칙")}</TableHead>
                  <TableHead>Tool</TableHead>
                  <TableHead>{tr("Target", "대상")}</TableHead>
                  <TableHead>{tr("Reason", "사유")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!data || data.items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={colCount} className="py-10 text-center text-sm text-muted-foreground">
                      {loading ? tr("Loading audit log…", "감사 로그 불러오는 중…") : tr("No audit events recorded.", "기록된 감사 이벤트가 없습니다.")}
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
              {tr(`Page ${pageIndex + 1} of ${totalPages} (${total} total)`, `페이지 ${pageIndex + 1} / ${totalPages} (총 ${total}건)`)}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={pageIndex === 0 || loading}
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
              >
                {tr("Previous", "이전")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={pageIndex + 1 >= totalPages || loading}
                onClick={() => setPageIndex((p) => p + 1)}
              >
                {tr("Next", "다음")}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

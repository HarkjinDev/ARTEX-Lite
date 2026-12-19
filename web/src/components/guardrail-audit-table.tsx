"use client";

import * as React from "react";
import { RefreshCwIcon, SearchIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import type { GuardrailAuditPage } from "@/lib/types";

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

export function GuardrailAuditTable({ fixedTaskId }: { fixedTaskId?: string }) {
  const [taskIdInput, setTaskIdInput] = React.useState(fixedTaskId ?? "");
  const [category, setCategory] = React.useState("all");
  const [action, setAction] = React.useState("all");
  const [query, setQuery] = React.useState("");
  const [pageIndex, setPageIndex] = React.useState(0);
  const [data, setData] = React.useState<GuardrailAuditPage | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");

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

  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total events</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{data?.total ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Blocked</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-destructive">{data?.block_count ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Allowed</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{data?.allow_count ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Lifecycle & policy events</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{data?.event_count ?? 0}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Audit Ledger</CardTitle>
              <CardDescription>
                Latest tool executions, MCP calls, skill loads, scope blocks, budget limits, and policy changes.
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
            <div className="relative min-w-48 flex-1 sm:max-w-xs">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Search tool, rule, target, or reason…"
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
                    <TableCell colSpan={fixedTaskId ? 8 : 9} className="py-10 text-center text-sm text-muted-foreground">
                      {loading ? "Loading audit log…" : "No audit events recorded."}
                    </TableCell>
                  </TableRow>
                ) : (
                  data.items.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs">{formatTimestamp(row.ts)}</TableCell>
                      {!fixedTaskId && (
                        <TableCell className="font-mono text-xs">{row.task_id > 0 ? `#${row.task_id}` : "Global"}</TableCell>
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
                      <TableCell className="max-w-44 truncate font-mono text-xs" title={row.target}>
                        {row.target || "—"}
                      </TableCell>
                      <TableCell className="max-w-sm whitespace-normal break-words text-xs text-muted-foreground">
                        {row.reason || "—"}
                      </TableCell>
                    </TableRow>
                  ))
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

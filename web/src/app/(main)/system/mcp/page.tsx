"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { PlusIcon, RefreshCwIcon, ServerIcon, Trash2Icon } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { InfoHint } from "@/components/info-hint";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { useTr } from "@/lib/i18n";
import type { MCPServer, MCPTool, Agent } from "@/lib/types";

type Transport = "stdio" | "http" | "sse";
type FormState = {
  name: string;
  transport: Transport;
  command: string;
  args: string;
  url: string;
  env: string;
  insecure: boolean;
  timeoutSeconds: string;
};
const emptyForm: FormState = {
  name: "",
  transport: "stdio",
  command: "",
  args: "",
  url: "",
  env: "",
  insecure: false,
  timeoutSeconds: "",
};

export default function MCPPage() {
  const tr = useTr();
  const [servers, setServers] = React.useState<MCPServer[]>([]);
  const [pendingDelete, setPendingDelete] = React.useState<MCPServer | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [agents, setAgents] = React.useState<Agent[]>([]);
  const [visibility, setVisibility] = React.useState<Record<number, string[]>>({});

  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<MCPServer | null>(null); // null = add mode
  const [tab, setTab] = React.useState<"config" | "tools">("config");
  const [form, setForm] = React.useState<FormState>(emptyForm);
  const [initialAgents, setInitialAgents] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [tools, setTools] = React.useState<MCPTool[]>([]);
  const [toolsLoading, setToolsLoading] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);

  const load = React.useCallback(() => {
    api.agents().then(setAgents).catch(() => {});
    api
      .mcpServers()
      .then((ss) => {
        setServers(ss);
        ss.forEach((s) =>
          api
            .resourceVisibility("mcp", s.id)
            .then((ids) => setVisibility((v) => ({ ...v, [s.id]: ids })))
            .catch(() => {}),
        );
      })
      .catch(() => {});
  }, []);
  React.useEffect(() => {
    load();
  }, [load]);

  function setF(patch: Partial<FormState>) {
    setForm((f) => ({ ...f, ...patch }));
  }

  function parseEnv(text: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const idx = trimmed.indexOf("=");
      if (idx > 0) {
        const key = trimmed.slice(0, idx).trim();
        if (key) out[key] = trimmed.slice(idx + 1).trim();
      }
    }
    return out;
  }
  function envToText(env: Record<string, string> | undefined): string {
    return Object.entries(env ?? {})
      .map(([k, v]) => `${k}=${v}`)
      .join("\n");
  }

  function openAdd() {
    setEditing(null);
    setForm(emptyForm);
    setInitialAgents([]);
    setTools([]);
    setTab("config");
    setOpen(true);
  }

  function openEdit(s: MCPServer) {
    setEditing(s);
    setForm({
      name: s.name,
      transport: s.transport,
      command: s.command ?? "",
      args: (s.args ?? []).join(" "),
      url: s.url ?? "",
      env: envToText(s.env),
      insecure: s.insecure ?? false,
      timeoutSeconds: s.timeout_seconds ? String(s.timeout_seconds) : "",
    });
    setTab("config");
    setOpen(true);
    loadTools(s.id);
  }

  async function loadTools(id: number) {
    setToolsLoading(true);
    try {
      setTools(await api.mcpTools(id));
    } catch {
      setTools([]);
    } finally {
      setToolsLoading(false);
    }
  }

  async function saveForm() {
    if (!form.name.trim()) {
      toast.error("Please fill in the name");
      return;
    }
    if (form.transport === "stdio" && !form.command.trim()) {
      toast.error("Please fill in the command");
      return;
    }
    if (form.transport !== "stdio" && !form.url.trim()) {
      toast.error("Please fill in the remote URL");
      return;
    }
    setSaving(true);
    try {
      const base =
        form.transport !== "stdio"
          ? {
              transport: form.transport,
              url: form.url.trim(),
              command: "",
              args: [] as string[],
              env: parseEnv(form.env), // in remote mode env holds request headers
              insecure: form.insecure,
              ...(Number.isFinite(Number(form.timeoutSeconds)) && Number(form.timeoutSeconds) > 0
                ? { timeout_seconds: Number(form.timeoutSeconds) }
                : {}),
            }
          : {
              transport: "stdio" as const,
              command: form.command.trim(),
              args: form.args.trim() ? form.args.trim().split(/\s+/) : [],
              env: parseEnv(form.env),
              insecure: false,
            };
      const saved = await api.saveMcpServer({
        ...(editing ? { id: editing.id } : {}),
        name: form.name.trim(),
        enabled: editing ? editing.enabled : true,
        ...base,
      });
      if (!editing && saved?.id && initialAgents.length > 0) {
        await Promise.allSettled(
          initialAgents.map((agentId) => api.toggleVisibility(agentId, "mcp", saved.id, true)),
        );
      }
      toast.success(editing ? "Saved" : "MCP server added");
      if (!editing) {
        setInitialAgents([]);
        setOpen(false);
      }
      load();
    } catch (e) {
      toast.error("Save failed: " + (e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function refreshTools() {
    if (!editing) return;
    setRefreshing(true);
    try {
      const t = await api.refreshMcpServer(editing.id);
      setTools(t);
      toast.success(`Found ${t.length} tools`);
      load();
    } catch (e) {
      toast.error("Refresh failed: " + (e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  async function confirmRemoveServer() {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.deleteMcpServer(pendingDelete.id);
      toast.success(tr(`Deleted: ${pendingDelete.name}`, `삭제됨: ${pendingDelete.name}`));
      setOpen(false);
      setPendingDelete(null);
      load();
    } catch (e) {
      toast.error(tr("Delete failed: ", "삭제 실패: ") + (e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  async function toggleEnabled(s: MCPServer) {
    try {
      await api.saveMcpServer({ ...s, enabled: !s.enabled });
      load();
    } catch (e) {
      toast.error("Operation failed: " + (e as Error).message);
    }
  }

  function toggleInitialAgent(agentId: string) {
    setInitialAgents((prev) =>
      prev.includes(agentId) ? prev.filter((id) => id !== agentId) : [...prev, agentId],
    );
  }

  function renderForm() {
    return (
      <div className="grid gap-4 py-4">
        <div className="grid gap-2">
          <Label>{tr("Transport", "전송 방식 (Transport)")}</Label>
          <div className="flex gap-2">
            <Button
              type="button"
              variant={form.transport === "stdio" ? "default" : "outline"}
              onClick={() => setF({ transport: "stdio" })}
            >
              {tr("stdio (local)", "stdio (로컬)")}
            </Button>
            <Button
              type="button"
              variant={form.transport === "http" ? "default" : "outline"}
              onClick={() => setF({ transport: "http" })}
            >
              {tr("http (remote)", "http (원격)")}
            </Button>
            <Button
              type="button"
              variant={form.transport === "sse" ? "default" : "outline"}
              onClick={() => setF({ transport: "sse" })}
            >
              {tr("sse (legacy)", "sse (구형)")}
            </Button>
          </div>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="m-name">{tr("Name", "이름")}</Label>
          <Input
            id="m-name"
            placeholder="filesystem"
            value={form.name}
            onChange={(e) => setF({ name: e.target.value })}
          />
        </div>
        {form.transport === "stdio" ? (
          <>
            <div className="grid gap-2">
              <Label htmlFor="m-cmd">{tr("Command", "실행 명령어")}</Label>
              <Input
                id="m-cmd"
                className="font-mono"
                placeholder="npx"
                value={form.command}
                onChange={(e) => setF({ command: e.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="m-args">{tr("Arguments (space-separated)", "인자 (공백 구분)")}</Label>
              <Input
                id="m-args"
                className="font-mono"
                placeholder="-y @modelcontextprotocol/server-filesystem /data"
                value={form.args}
                onChange={(e) => setF({ args: e.target.value })}
              />
            </div>
          </>
        ) : (
          <div className="grid gap-2">
            <Label htmlFor="m-url">{tr("Remote URL", "원격 URL")}</Label>
            <Input
              id="m-url"
              className="font-mono"
              placeholder="https://mcp.example.com/mcp"
              value={form.url}
              onChange={(e) => setF({ url: e.target.value })}
            />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={form.insecure}
                onCheckedChange={(v) => setF({ insecure: v === true })}
              />
              {tr("Skip TLS certificate verification (self-signed certs)", "TLS 인증서 검증 생략 (자체 서명 인증서)")}
            </label>
            <Label htmlFor="m-timeout">{tr("Request timeout (seconds, default 120)", "요청 타임아웃 (초, 기본 120)")}</Label>
            <Input
              id="m-timeout"
              type="number"
              min={5}
              placeholder="120"
              value={form.timeoutSeconds}
              onChange={(e) => setF({ timeoutSeconds: e.target.value })}
            />
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor="m-env">
            {form.transport !== "stdio"
              ? tr("Request headers (one KEY=VALUE per line, e.g. Authorization=Bearer xxx)", "요청 헤더 (줄당 KEY=VALUE 형식, 예: Authorization=Bearer xxx)")
              : tr("Environment variables (one KEY=VALUE per line)", "환경 변수 (줄당 KEY=VALUE 형식)")}
          </Label>
          <Textarea
            id="m-env"
            className="font-mono"
            placeholder={
              form.transport !== "stdio" ? "Authorization=Bearer xxxx" : "API_KEY=xxxx\nFOO=bar"
            }
            value={form.env}
            onChange={(e) => setF({ env: e.target.value })}
          />
        </div>
        {!editing ? (
          <div className="grid gap-2">
            <Label>{tr("Initial agents (optional)", "초기 허용 Agent (선택)")}</Label>
            <p className="text-muted-foreground text-xs">
              {tr(
                "Selected agents will get access once created. Change later in Agent.",
                "생성 즉시 선택한 Agent에 접근 권한이 부여됩니다. 이후에는 Agent 메뉴에서 변경할 수 있습니다.",
              )}
            </p>
            {agents.length === 0 ? (
              <span className="text-muted-foreground text-xs">{tr("(no agents)", "(등록된 Agent 없음)")}</span>
            ) : (
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {agents.map((a) => (
                  <label key={a.key} className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={initialAgents.includes(a.id)}
                      onCheckedChange={() => toggleInitialAgent(a.id)}
                    />
                    {a.name}
                  </label>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-muted-foreground text-xs">{tr("Assigned agents", "할당된 Agent")}</Label>
              <Link
                href="/system/agents"
                className="text-primary text-xs underline-offset-4 hover:underline"
              >
                {tr("Manage in Agent →", "Agent에서 관리 →")}
              </Link>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {agents
                .filter((a) => (visibility[editing.id] ?? []).includes(a.id))
                .map((a) => (
                  <Badge key={a.key} variant="secondary" className="font-normal">
                    {a.name}
                  </Badge>
                ))}
              {agents.filter((a) => (visibility[editing.id] ?? []).includes(a.id)).length === 0 && (
                <span className="text-muted-foreground text-xs">{tr("(none)", "(없음)")}</span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  function renderTools() {
    return (
      <div className="flex flex-col gap-3 py-4">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground text-sm">{tr(`${tools.length} tools`, `도구 ${tools.length}개`)}</span>
          <Button size="sm" variant="outline" disabled={refreshing} onClick={refreshTools}>
            <RefreshCwIcon className={refreshing ? "animate-spin" : ""} /> {tr("Refresh", "새로고침")}
          </Button>
        </div>
        {toolsLoading ? (
          <p className="text-muted-foreground text-sm">{tr("Loading…", "불러오는 중…")}</p>
        ) : tools.length === 0 ? (
          <p className="text-muted-foreground text-sm">{tr("No tools discovered yet; click refresh to fetch again.", "검색된 도구가 없습니다. 새로고침을 클릭해 다시 조회하세요.")}</p>
        ) : (
          <div className="flex flex-col divide-y">
            {tools.map((t) => (
              <div key={t.name} className="py-2.5">
                <code className="font-mono text-sm">{t.name}</code>
                {t.description && (
                  <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
                    {t.description}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-6">
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-semibold tracking-tight">MCP</h1>
        <InfoHint
          side="right"
          text={tr(
            "External MCP tool servers · manage agent access in Agent",
            "외부 MCP 도구 서버 · Agent 접근 권한은 Agent 메뉴에서 관리",
          )}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <button
          type="button"
          onClick={openAdd}
          className="text-foreground/70 border-foreground/70 hover:bg-muted/60 hover:shadow-sm flex min-h-[116px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed transition"
        >
          <PlusIcon className="size-6" />
          <span className="text-sm">{tr("Add MCP", "MCP 추가")}</span>
        </button>

        {servers.map((s) => (
          <Card
            key={s.id}
            onClick={() => openEdit(s)}
            className="hover:border-primary/60 cursor-pointer gap-3 overflow-hidden transition hover:shadow-sm"
          >
            <CardHeader className="gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <ServerIcon className="text-muted-foreground size-4 shrink-0" />
                  <CardTitle className="truncate text-base" title={s.name}>
                    {s.name}
                  </CardTitle>
                </div>
                <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <Switch
                    checked={s.enabled}
                    onCheckedChange={() => toggleEnabled(s)}
                    aria-label="Enable"
                  />
                  <Button
                    size="icon"
                    variant="outline"
                    className="size-8"
                    aria-label={tr("Delete", "삭제")}
                    onClick={() => setPendingDelete(s)}
                  >
                    <Trash2Icon className="size-4 text-destructive" />
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="text-[11px] uppercase">
                  {s.transport}
                </Badge>
                {s.last_connect_ok === false ? (
                  <Badge variant="destructive" className="max-w-full truncate text-[11px] font-normal" title={s.last_connect_err ?? "connect failed"}>
                    down: {s.last_connect_err ? s.last_connect_err.slice(0, 60) : "connect failed"}
                  </Badge>
                ) : s.last_connect_ok === true ? (
                  <Badge variant="secondary" className="text-[11px] font-normal">
                    ok {s.last_connect_at ? new Date(s.last_connect_at).toLocaleTimeString() : ""}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-muted-foreground text-[11px] font-normal">
                    {tr("not connected yet", "미연결")}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent className="grid gap-3">
              <p className="text-muted-foreground text-sm">
                {s.tools && s.tools.length > 0 ? tr(`${s.tools.length} tools`, `도구 ${s.tools.length}개`) : tr("No tools discovered yet", "검색된 도구 없음")}
              </p>
              <div className="grid gap-2" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground text-xs">{tr("Assigned agents", "할당된 Agent")}</span>
                  <Link
                    href="/system/agents"
                    className="text-primary text-xs underline-offset-4 hover:underline"
                  >
                    {tr("Manage in Agent →", "Agent에서 관리 →")}
                  </Link>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {agents
                    .filter((a) => (visibility[s.id] ?? []).includes(a.id))
                    .map((a) => (
                      <Badge key={a.key} variant="secondary" className="font-normal">
                        {a.name}
                      </Badge>
                    ))}
                  {agents.filter((a) => (visibility[s.id] ?? []).includes(a.id)).length === 0 && (
                    <span className="text-muted-foreground text-xs">{tr("(none)", "(없음)")}</span>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="w-full data-[side=right]:sm:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle>{editing ? editing.name : tr("Add MCP server", "MCP 서버 추가")}</SheetTitle>
            <SheetDescription>
              {tr("stdio (local process) or http (remote Streamable HTTP)", "stdio(로컬 프로세스) 또는 http(원격 Streamable HTTP)")}
            </SheetDescription>
          </SheetHeader>

          {editing ? (
            <Tabs
              value={tab}
              onValueChange={(v) => setTab(v as "config" | "tools")}
              className="flex min-h-0 flex-1 flex-col px-4"
            >
              <TabsList>
                <TabsTrigger value="config">{tr("Config", "설정")}</TabsTrigger>
                <TabsTrigger value="tools">
                  Tools{tools.length ? ` (${tools.length})` : ""}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="config" className="min-h-0 flex-1 overflow-y-auto">
                {renderForm()}
                <div className="flex gap-2 pt-2 pb-6">
                  <Button onClick={saveForm} disabled={saving}>
                    {tr("Save", "저장")}
                  </Button>
                </div>
              </TabsContent>
              <TabsContent value="tools" className="min-h-0 flex-1 overflow-y-auto">
                {renderTools()}
              </TabsContent>
            </Tabs>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4">
              {renderForm()}
              <div className="pt-2 pb-6">
                <Button onClick={saveForm} disabled={saving}>
                  <PlusIcon /> {tr("Add", "추가")}
                </Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => { if (!o && !deleting) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr(`Delete MCP server "${pendingDelete?.name}"?`, `MCP 서버 "${pendingDelete?.name}"을(를) 삭제할까요?`)}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tr(
                "This removes the MCP server configuration and all agent bindings. This action cannot be undone.",
                "이 MCP 서버 설정과 모든 Agent 바인딩이 함께 삭제됩니다. 이 작업은 되돌릴 수 없습니다.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{tr("Cancel", "취소")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void confirmRemoveServer();
              }}
            >
              {deleting ? tr("Deleting…", "삭제 중…") : tr("Delete", "삭제")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

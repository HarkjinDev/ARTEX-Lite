"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { PlayIcon, PlusIcon, RotateCcwIcon, SaveIcon, SearchIcon, Trash2Icon } from "lucide-react";

import { InfoHint } from "@/components/info-hint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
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
import { api } from "@/lib/api";
import { useTr } from "@/lib/i18n";
import type { Agent, Tool } from "@/lib/types";

// Traffic tools are host tools gated by the global traffic capture switch: bindable, but
// only usable when capture is on. Keep in sync with traffic.SeedToolMetas.
const TRAFFIC_TOOL_KEYS = new Set(["traffic_search", "traffic_get"]);

// paramRows flattens schema.properties into an ordered row list for editing.
// name/type/required are read-only (welded to the Go handler); description/default
// are editable. Non-scalar params (array/object) can't carry an editable default.
// parentKey is set for rows that live inside an array param's items.properties.
type ParamRow = {
  name: string;
  type: string;
  required: boolean;
  description: string;
  defaultStr: string; // "" = no default declared
  scalar: boolean;
  parentKey?: string; // set when this is a sub-field of an array param's items
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toRows(schema: Record<string, any>): ParamRow[] {
  const props = (schema?.properties ?? {}) as Record<string, Record<string, unknown>>;
  const required = new Set<string>((schema?.required as string[]) ?? []);
  const rows: ParamRow[] = [];
  for (const [name, p] of Object.entries(props)) {
    const type = String(p?.type ?? "");
    const hasDefault = p != null && "default" in p && (p as Record<string, unknown>).default != null;
    rows.push({
      name, type,
      required: required.has(name),
      description: String(p?.description ?? ""),
      defaultStr: hasDefault ? String((p as Record<string, unknown>).default) : "",
      scalar: ["string", "integer", "number", "boolean"].includes(type),
    });
    // Expand items.properties for array params so sub-fields are editable.
    if (type === "array") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const itemProps = (p as any)?.items?.properties as Record<string, Record<string, unknown>> | undefined;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const itemRequired = new Set<string>(((p as any)?.items?.required as string[]) ?? []);
      if (itemProps) {
        for (const [subName, subP] of Object.entries(itemProps)) {
          const subType = String((subP as Record<string, unknown>)?.type ?? "");
          const subHasDefault = subP != null && "default" in subP && subP.default != null;
          rows.push({
            name: subName, type: subType,
            required: itemRequired.has(subName),
            description: String(subP?.description ?? ""),
            defaultStr: subHasDefault ? String(subP.default) : "",
            scalar: ["string", "integer", "number", "boolean"].includes(subType),
            parentKey: name,
          });
        }
      }
    }
  }
  return rows;
}

// coerceDefault turns the edited default string back into a typed JSON value, or
// undefined to drop the "default" key entirely.
function coerceDefault(type: string, raw: string): unknown {
  const s = raw.trim();
  if (s === "") return undefined;
  if (type === "integer" || type === "number") {
    const n = Number(s);
    return Number.isNaN(n) ? undefined : n;
  }
  if (type === "boolean") return s === "true";
  return raw;
}

// applyRows writes edited rows back into a deep-copied schema (structure untouched).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyRows(schema: Record<string, any>, rows: ParamRow[]): Record<string, any> {
  const next = structuredClone(schema ?? {});
  const props = (next.properties ?? {}) as Record<string, Record<string, unknown>>;
  for (const r of rows) {
    if (r.parentKey) {
      // Sub-field of an array param's items.properties
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const parent = props[r.parentKey] as any;
      const subP = parent?.items?.properties?.[r.name] as Record<string, unknown> | undefined;
      if (!subP) continue;
      subP.description = r.description;
      if (r.scalar) {
        const dv = coerceDefault(r.type, r.defaultStr);
        if (dv === undefined) delete subP.default;
        else subP.default = dv;
      }
    } else {
      const p = props[r.name];
      if (!p) continue;
      p.description = r.description;
      if (r.scalar) {
        const dv = coerceDefault(r.type, r.defaultStr);
        if (dv === undefined) delete p.default;
        else p.default = dv;
      }
    }
  }
  return next;
}

// ToolEditor is the full edit form for one tool, rendered inside the drawer.
function ToolEditor({
  tool,
  agents,
  captureOn,
  onSaved,
  onClose,
}: {
  tool: Tool;
  agents: Agent[];
  captureOn: boolean;
  onSaved: () => void;
  onClose: () => void;
}) {
  const tr = useTr();
  // traffic tools can't be bound/enabled until the global traffic capture switch is on.
  const trafficGated = TRAFFIC_TOOL_KEYS.has(tool.key) && !captureOn;
  const [description, setDescription] = React.useState(tool.description);
  const [enabled, setEnabled] = React.useState(tool.enabled);
  const [rows, setRows] = React.useState<ParamRow[]>(() => toRows(tool.schema));
  const [saving, setSaving] = React.useState(false);

  const setRow = (i: number, patch: Partial<ParamRow>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function save() {
    setSaving(true);
    try {
      await api.saveTool(tool.key, {
        description,
        schema: applyRows(tool.schema, rows),
        agents: tool.agents,
        enabled,
      });
      toast.success(`Tool "${tool.key}" saved`);
      onSaved();
      onClose();
    } catch (e) {
      toast.error("Save failed: " + (e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function reset() {
    try {
      await api.resetTool(tool.key);
      toast.success(`Restored "${tool.key}" to the code default`);
      onSaved();
      onClose();
    } catch (e) {
      toast.error("Restore failed: " + (e as Error).message);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4">
        {trafficGated && (
          <div className="border-amber-500/40 bg-amber-500/10 text-muted-foreground rounded-md border px-3 py-2 text-xs">
            {tr(
              'This tool depends on traffic capture. Enable traffic capture under "System settings" first before binding it to agents and enabling it.',
              '이 도구는 트래픽 캡처에 의존합니다. 먼저 "시스템 설정"에서 트래픽 캡처를 활성화한 뒤 Agent에 바인딩하세요.',
            )}
          </div>
        )}
        {/* read-only assigned agents + enable switch */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid flex-1 gap-1.5">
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
              {tool.agents.map((k) => {
                const ag = agents.find((a) => a.key === k);
                return (
                  <Badge key={k} variant="secondary" className="font-normal">
                    {ag ? ag.name : k}
                  </Badge>
                );
              })}
              {tool.agents.length === 0 && (
                <span className="text-muted-foreground text-xs">{tr("(none)", "(없음)")}</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Switch checked={enabled} onCheckedChange={setEnabled} id={`en-${tool.key}`} />
            <Label htmlFor={`en-${tool.key}`} className="text-sm">
              {tr("Enable", "활성화")}
            </Label>
          </div>
        </div>

        {/* description */}
        <div className="grid gap-1.5">
          <Label className="text-muted-foreground text-xs">{tr("Tool description (sent to the model)", "도구 설명 (모델에 전달됨)")}</Label>
          <Textarea
            className="font-mono text-xs"
            rows={6}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        {/* params */}
        <div className="grid gap-2">
          <Label className="text-muted-foreground text-xs">
            {tr(
              "Parameters (name / type / required are read-only; description and default are editable)",
              "파라미터 (이름·타입·필수 여부는 읽기 전용이며 설명과 기본값만 편집 가능)",
            )}
          </Label>
          {rows.length === 0 && <span className="text-muted-foreground text-xs">{tr("(no parameters)", "(파라미터 없음)")}</span>}
          {rows.map((r, i) => (
            <div
              key={(r.parentKey ?? "") + "." + r.name}
              className={r.parentKey
                ? "border-l-2 border-muted ml-3 pl-3 grid gap-2 py-2"
                : "grid gap-2 rounded-md border p-3"
              }
            >
              <div className="flex flex-wrap items-center gap-2">
                {r.parentKey && <span className="text-muted-foreground font-mono text-[10px]">↳</span>}
                <span className="font-mono text-sm">{r.name}</span>
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                  {r.type || "?"}
                </Badge>
                {r.required && (
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                    Required
                  </Badge>
                )}
                {r.parentKey && (
                  <span className="text-muted-foreground text-[10px]">items sub-field</span>
                )}
              </div>
              <div className="grid gap-2">
                <div className="grid gap-1">
                  <Label className="text-muted-foreground text-[11px]">Description</Label>
                  <Input
                    className="text-xs"
                    value={r.description}
                    onChange={(e) => setRow(i, { description: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-muted-foreground text-[11px]">Default</Label>
                  <Input
                    className="text-xs"
                    placeholder={r.scalar ? "(empty = no default)" : "scalars only"}
                    disabled={!r.scalar}
                    value={r.defaultStr}
                    onChange={(e) => setRow(i, { defaultStr: e.target.value })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <Separator className="mt-4" />
      <div className="flex flex-wrap gap-2 p-4">
        <Button size="sm" onClick={save} disabled={saving}>
          <SaveIcon /> {tr("Save", "저장")}
        </Button>
        <Button size="sm" variant="outline" onClick={reset}>
          <RotateCcwIcon /> {tr("Restore defaults", "기본값 복원")}
        </Button>
      </div>
    </div>
  );
}

// ToolGridCard is one clickable tile in the catalog grid.
function ToolGridCard({ tool, onClick }: { tool: Tool; onClick: () => void }) {
  const tr = useTr();
  return (
    <button
      type="button"
      onClick={onClick}
      className="hover:border-primary/50 hover:bg-muted/40 focus-visible:ring-ring flex flex-col gap-2 rounded-lg border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-medium">{tool.key}</span>
        {tool.system ? (
          <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
            {tr("System", "시스템")}
          </Badge>
        ) : (
          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
            {tr("Custom", "사용자 정의")} · {tool.kind}
          </Badge>
        )}
        {tool.deferred && (
          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
            deferred
          </Badge>
        )}
        {!tool.enabled && (
          <Badge variant="outline" className="text-destructive px-1.5 py-0 text-[10px]">
            {tr("Disabled", "비활성")}
          </Badge>
        )}
        <Badge
          variant="secondary"
          className="ml-auto px-1.5 py-0 text-[10px] tabular-nums"
          title={tr(`${tool.calls ?? 0} calls in total`, `총 ${tool.calls ?? 0}회 호출`)}
        >
          {tr(`${tool.calls ?? 0} calls`, `${tool.calls ?? 0}회`)}
        </Badge>
      </div>
      <p className="text-muted-foreground line-clamp-1 h-4 text-xs">
        {tool.description || tr("(no description)", "(설명 없음)")}
      </p>
      <div className="mt-auto flex flex-wrap gap-1 pt-1">
        {tool.agents.length === 0 && (
          <span className="text-muted-foreground text-[10px]">{tr("(no agents bound)", "(바인딩된 Agent 없음)")}</span>
        )}
        {tool.agents.map((a) => (
          <Badge key={a} variant="outline" className="px-1.5 py-0 text-[10px]">
            {a}
          </Badge>
        ))}
      </div>
    </button>
  );
}

export default function ToolsPage() {
  const tr = useTr();
  const [tools, setTools] = React.useState<Tool[]>([]);
  const [agents, setAgents] = React.useState<Agent[]>([]);
  const [captureOn, setCaptureOn] = React.useState(false);
  const [selectedKey, setSelectedKey] = React.useState<string | null>(null);
  const [customEdit, setCustomEdit] = React.useState<Tool | "new" | null>(null);

  const reload = React.useCallback(() => {
    api.tools().then(setTools).catch(() => setTools([]));
  }, []);
  React.useEffect(() => {
    reload();
    api.agents().then(setAgents).catch(() => {});
    api.settings().then((s) => setCaptureOn(!!s.traffic_capture)).catch(() => {});
  }, [reload]);

  const [query, setQuery] = React.useState("");

  const selected = tools.find((t) => t.key === selectedKey) ?? null;
  const matchTool = React.useCallback((t: Tool) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      t.key.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      t.agents.some((a) => a.toLowerCase().includes(q))
    );
  }, [query]);
  const systemTools = tools.filter((t) => t.system && matchTool(t));
  const customTools = tools.filter((t) => !t.system && matchTool(t));
  const allSystemCount = tools.filter((t) => t.system).length;
  const allCustomCount = tools.filter((t) => !t.system).length;
  // clicking a built-in tool opens the binding drawer; a custom tool opens its full editor.
  const openTool = (t: Tool) => (t.system ? setSelectedKey(t.key) : setCustomEdit(t));

  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight">Tools</h1>
          <InfoHint
            side="right"
            text={tr("Manage agent tool bindings in Agent.", "Agent별 도구 바인딩은 Agent 메뉴에서 관리합니다.")}
          />
        </div>
        <div className="relative w-64">
          <SearchIcon className="text-muted-foreground absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2" />
          <Input
            className="h-8 pl-8 text-sm"
            placeholder={tr("Search tool name, description, agent…", "도구명, 설명, Agent 검색…")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <Tabs defaultValue="system">
        <TabsList>
          <TabsTrigger value="system">{tr("System tools", "시스템 도구")}</TabsTrigger>
          <TabsTrigger value="custom">{tr("Custom tools", "사용자 정의 도구")}</TabsTrigger>
        </TabsList>

        <TabsContent value="system">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {tr("System tools", "시스템 도구")}
                <span className="text-muted-foreground text-xs font-normal tabular-nums">
                  {query.trim() ? `${systemTools.length} / ${allSystemCount}` : allSystemCount}
                </span>
                <InfoHint
                  text={tr(
                    "Click a card to edit description and parameter defaults.",
                    "카드를 클릭해 설명과 파라미터 기본값을 편집합니다.",
                  )}
                />
              </CardTitle>
            </CardHeader>
            <CardContent>
              {systemTools.length === 0 ? (
                <p className="text-muted-foreground py-6 text-center text-sm">
                  {query.trim()
                    ? tr("No matching system tools", "일치하는 시스템 도구가 없습니다")
                    : tr("(no system tools yet, waiting for the backend seed)", "(시스템 도구가 아직 없습니다)")}
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {systemTools.map((t) => (
                    <ToolGridCard key={t.key} tool={t} onClick={() => openTool(t)} />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="custom">
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <CardTitle className="flex items-center gap-2">
                  {tr("Custom tools", "사용자 정의 도구")}
                  <span className="text-muted-foreground text-xs font-normal tabular-nums">
                    {query.trim() ? `${customTools.length} / ${allCustomCount}` : allCustomCount}
                  </span>
                  <InfoHint
                    text={tr(
                      "Supports shell, command, Python script, and HTTP API tools. Click a card to edit.",
                      "shell·command·Python script·HTTP API 도구를 지원합니다. 카드를 클릭해 편집합니다.",
                    )}
                  />
                </CardTitle>
                <Button size="sm" onClick={() => setCustomEdit("new")}>
                  <PlusIcon /> {tr("Create custom tool", "사용자 도구 추가")}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {customTools.length === 0 ? (
                <p className="text-muted-foreground py-6 text-center text-sm">
                  {query.trim()
                    ? tr("No matching custom tools", "일치하는 사용자 정의 도구가 없습니다")
                    : tr("(no custom tools yet; click 'Create custom tool' in the top right)", "(등록된 사용자 정의 도구가 없습니다. 우측 상단의 '사용자 도구 추가'를 클릭하세요)")}
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {customTools.map((t) => (
                    <ToolGridCard key={t.key} tool={t} onClick={() => openTool(t)} />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelectedKey(null)}>
        <SheetContent
          side="right"
          className="gap-0 p-0 data-[side=right]:w-[30vw] data-[side=right]:sm:max-w-[30vw]"
        >
          {selected && (
            <>
              <SheetHeader className="px-4">
                <SheetTitle className="font-mono">{selected.key}</SheetTitle>
                <SheetDescription>
                  {tr("Edit description and parameter defaults (manage agent bindings in Agent)", "도구 설명과 파라미터 기본값 편집 (Agent 바인딩은 Agent 메뉴에서 관리)")}
                </SheetDescription>
              </SheetHeader>
              <ToolEditor
                key={selected.key}
                tool={selected}
                agents={agents}
                captureOn={captureOn}
                onSaved={reload}
                onClose={() => setSelectedKey(null)}
              />
            </>
          )}
        </SheetContent>
      </Sheet>

      <CustomToolDialog
        edit={customEdit}
        agents={agents}
        onClose={() => setCustomEdit(null)}
        onSaved={() => {
          setCustomEdit(null);
          reload();
        }}
      />
    </div>
  );
}

// ---- custom tool editor ----

type ExecState = {
  command: string;
  code: string;
  method: string;
  url: string;
  headers: string;
  body: string;
  timeout_ms: string;
  proxy: string;
  use_recording_proxy: boolean;
};

function CustomToolDialog({
  edit,
  agents,
  onClose,
  onSaved,
}: {
  edit: Tool | "new" | null;
  agents: Agent[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const tr = useTr();
  const isNew = edit === "new";
  const tool = edit && edit !== "new" ? edit : null;
  const [key, setKey] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [kind, setKind] = React.useState<"shell" | "command" | "script" | "http">("shell");
  const [ex, setEx] = React.useState<ExecState>({
    command: "", code: "", method: "GET", url: "", headers: "", body: "", timeout_ms: "", proxy: "", use_recording_proxy: false,
  });
  const [schemaText, setSchemaText] = React.useState("");
  const [bound, setBound] = React.useState<string[]>([]);
  const [deferred, setDeferred] = React.useState(false);
  const [enabled, setEnabled] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [paramsText, setParamsText] = React.useState("");
  const [testing, setTesting] = React.useState(false);
  const [testResult, setTestResult] = React.useState<{ output: string; is_error: boolean } | null>(null);

  // (re)load form state when opening.
  React.useEffect(() => {
    if (!edit) {
      setDeleteOpen(false);
      return;
    }
    setDeleteOpen(false);
    setParamsText(""); setTestResult(null);
    if (edit === "new") {
      setKey(""); setDescription(""); setKind("shell");
      setEx({ command: "", code: "", method: "GET", url: "", headers: "", body: "", timeout_ms: "", proxy: "", use_recording_proxy: false });
      setSchemaText(""); setBound([]); setDeferred(false); setEnabled(true);
      return;
    }
    const t = edit;
    const e = (t.exec ?? {}) as Record<string, unknown>;
    setKey(t.key);
    setDescription(t.description);
    setKind((t.kind as "shell" | "command" | "script" | "http") ?? "shell");
    setEx({
      command: String(e.command ?? ""),
      code: String(e.code ?? ""),
      method: String(e.method ?? "GET"),
      url: String(e.url ?? ""),
      headers: e.headers ? JSON.stringify(e.headers, null, 2) : "",
      body: String(e.body ?? ""),
      timeout_ms: e.timeout_ms ? String(e.timeout_ms) : "",
      proxy: String(e.proxy ?? ""),
      use_recording_proxy: !!e.use_recording_proxy,
    });
    setSchemaText(t.schema && Object.keys(t.schema).length ? JSON.stringify(t.schema, null, 2) : "");
    setBound(t.agents ?? []);
    setDeferred(!!t.deferred);
    setEnabled(t.enabled);
  }, [edit]);

  const toggleAgent = (k: string) => setBound((b) => (b.includes(k) ? b.filter((x) => x !== k) : [...b, k]));

  function buildExec(): Record<string, unknown> {
    if (kind === "shell") return {};
    const t = ex.timeout_ms ? Number(ex.timeout_ms) : undefined;
    if (kind === "command") return { command: ex.command, timeout_ms: t };
    if (kind === "script") return { code: ex.code, timeout_ms: t };
    let headers: Record<string, string> = {};
    if (ex.headers.trim()) {
      try { headers = JSON.parse(ex.headers); } catch { /* validated on save */ }
    }
    return { method: ex.method, url: ex.url, headers, body: ex.body, timeout_ms: t, proxy: ex.proxy, use_recording_proxy: ex.use_recording_proxy };
  }

  async function save() {
    if (isNew && !/^[a-z][a-z0-9_]*$/.test(key.trim())) {
      toast.error(
        tr(
          "key must start with a lowercase letter and contain only lowercase letters/digits/underscores",
          "키는 영문 소문자로 시작해야 하며 소문자·숫자·밑줄(_)만 사용할 수 있습니다",
        ),
      );
      return;
    }
    let schema: Record<string, unknown> = {};
    if (schemaText.trim()) {
      try { schema = JSON.parse(schemaText); } catch { toast.error(tr("Invalid parameter JSON Schema", "파라미터 JSON Schema 형식이 올바르지 않습니다")); return; }
    }
    if (kind === "http" && ex.headers.trim()) {
      try { JSON.parse(ex.headers); } catch { toast.error(tr("Invalid headers JSON", "헤더 JSON 형식이 올바르지 않습니다")); return; }
    }
    if (kind === "http") {
      const props = (schema as { properties?: Record<string, unknown> }).properties;
      if (!props || Object.keys(props).length === 0) {
        toast.error(
          tr(
            "http tools must provide a parameter JSON Schema (with properties; cannot be empty)",
            "http 도구는 properties를 포함한 파라미터 JSON Schema가 필수입니다",
          ),
        );
        return;
      }
    }
    setSaving(true);
    const payload = { description, schema: kind === "shell" ? {} : schema, agents: bound, enabled, kind, exec: buildExec(), deferred: kind === "shell" ? false : deferred };
    try {
      if (isNew) await api.createCustomTool({ key: key.trim(), ...payload });
      else await api.updateCustomTool(tool!.key, payload);
      toast.success(isNew ? tr("Custom tool created", "사용자 정의 도구를 생성했습니다") : tr("Saved", "저장했습니다"));
      onSaved();
    } catch (e) {
      toast.error(tr("Save failed: ", "저장 실패: ") + (e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function del() {
    if (!tool || deleting) return;
    setDeleting(true);
    try {
      await api.deleteCustomTool(tool.key);
      toast.success(tr("Deleted", "삭제했습니다"));
      setDeleteOpen(false);
      onSaved();
    } catch (e) {
      toast.error(tr("Delete failed: ", "삭제 실패: ") + (e as Error).message);
    } finally {
      setDeleting(false);
    }
  }
  // runTest dry-runs the CURRENT form (unsaved) with the sample params, so a
  // template/script/request can be debugged before saving.
  async function runTest() {
    let params: Record<string, unknown> = {};
    if (paramsText.trim()) {
      try { params = JSON.parse(paramsText); } catch { toast.error(tr("Invalid test parameter JSON", "테스트 파라미터 JSON 형식이 올바르지 않습니다")); return; }
    }
    if (kind === "http" && ex.headers.trim()) {
      try { JSON.parse(ex.headers); } catch { toast.error(tr("Invalid headers JSON", "헤더 JSON 형식이 올바르지 않습니다")); return; }
    }
    setTesting(true);
    setTestResult(null);
    try {
      // key: a saved tool's stored secrets replace the masked placeholders.
      const r = await api.testCustomTool({ key: tool?.key, kind, exec: buildExec(), params });
      setTestResult(r);
    } catch (e) {
      setTestResult({ output: (e as Error).message, is_error: true });
    } finally {
      setTesting(false);
    }
  }

  return (
    <>
    <Sheet open={!!edit} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="flex flex-col gap-0 p-0 data-[side=right]:w-[45vw] data-[side=right]:sm:max-w-[45vw] data-[side=right]:min-w-[480px]"
      >
        <SheetHeader className="px-4">
          <SheetTitle className="flex items-center gap-2">
            {isNew ? tr("Create custom tool", "사용자 정의 도구 추가") : tr(`Edit ${tool?.key}`, `${tool?.key} 편집`)}
            <InfoHint
              text={tr(
                "shell = bash environment declaration (name + description only); command/script/http require an execution spec.",
                "shell은 bash 환경 선언(이름+설명만 필요)이며, command/script/http는 실행 명세가 필요합니다.",
              )}
            />
          </SheetTitle>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
          <div className="grid gap-1.5">
            <Label className="text-xs">{tr("Key", "키 (Key)")}</Label>
            <Input className="font-mono" placeholder={tr("e.g. nmap_scan", "예: nmap_scan")} value={key} disabled={!isNew}
              onChange={(e) => setKey(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs">{tr("Description (sent to the model)", "설명 (모델에 전달됨)")}</Label>
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className="grid gap-1.5">
            <Label className="text-xs">{tr("Type", "유형")}</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as "shell" | "command" | "script" | "http")}>
              <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="shell">{tr("shell (bash environment declaration)", "shell (bash 환경 선언)")}</SelectItem>
                <SelectItem value="command">{tr("command (shell command template)", "command (셸 명령 템플릿)")}</SelectItem>
                <SelectItem value="script">{tr("script (Python script)", "script (Python 스크립트)")}</SelectItem>
                <SelectItem value="http">{tr("http (API request)", "http (API 요청)")}</SelectItem>
              </SelectContent>
            </Select>
            {kind === "shell" && (
              <p className="text-muted-foreground text-xs">
                {tr(
                  'Suited to well-known tools like nmap, sqlmap, ffuf — the model already knows their usage; you only need to declare "can be invoked in bash". The name + description are appended to the Bash tool\'s description.',
                  'nmap, sqlmap, ffuf처럼 모델이 이미 사용법을 아는 CLI 도구에 적합합니다. 이름과 설명이 Bash 도구 설명에 추가됩니다.',
                )}
              </p>
            )}
          </div>

          {kind === "command" && (
            <div className="grid gap-1.5">
              <Label className="text-xs">
                {tr("Command template (placeholder {param}, e.g. nmap -p {ports} {target})", "명령 템플릿 (치환자 {param}, 예: nmap -p {ports} {target})")}
              </Label>
              <Textarea className="font-mono text-xs" rows={2} value={ex.command}
                onChange={(e) => setEx({ ...ex, command: e.target.value })} />
            </div>
          )}
          {kind === "script" && (
            <div className="grid gap-1.5">
              <Label className="text-xs">
                {tr('Python body (params arrive via stdin JSON / os.environ["TOOL_X"])', 'Python 코드 (파라미터는 stdin JSON 또는 os.environ["TOOL_X"]로 전달)')}
              </Label>
              <Textarea className="font-mono text-xs" rows={10} value={ex.code}
                placeholder={'import json,sys\nargs=json.load(sys.stdin)\nprint(...)'}
                onChange={(e) => setEx({ ...ex, code: e.target.value })} />
            </div>
          )}
          {kind === "http" && (
            <div className="grid gap-2">
              <div className="flex gap-2">
                <div className="grid gap-1.5">
                  <Label className="text-xs">{tr("Method", "메서드")}</Label>
                  <Input className="w-24" value={ex.method} onChange={(e) => setEx({ ...ex, method: e.target.value })} />
                </div>
                <div className="grid flex-1 gap-1.5">
                  <Label className="text-xs">{tr("URL (may contain {param})", "URL ({param} 치환자 사용 가능)")}</Label>
                  <Input className="font-mono text-xs" value={ex.url} onChange={(e) => setEx({ ...ex, url: e.target.value })} />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs">{tr("Headers (JSON, may contain {param})", "헤더 (JSON, {param} 사용 가능)")}</Label>
                <Textarea className="font-mono text-xs" rows={2} value={ex.headers}
                  placeholder={'{"Authorization": "Bearer {token}"}'} onChange={(e) => setEx({ ...ex, headers: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs">{tr("Body (may contain {param})", "본문 ({param} 사용 가능)")}</Label>
                <Textarea className="font-mono text-xs" rows={2} value={ex.body} onChange={(e) => setEx({ ...ex, body: e.target.value })} />
              </div>
              <div className="flex items-center gap-4">
                <div className="grid gap-1.5">
                  <Label className="text-xs">{tr("Proxy URL (empty = direct)", "프록시 URL (비워 두면 직접 연결)")}</Label>
                  <Input className="font-mono text-xs w-56" value={ex.proxy} onChange={(e) => setEx({ ...ex, proxy: e.target.value })} />
                </div>
                <label className="mt-4 flex items-center gap-2 text-sm">
                  <Checkbox checked={ex.use_recording_proxy} onCheckedChange={(v) => setEx({ ...ex, use_recording_proxy: !!v })} />
                  {tr("Use recording proxy", "트래픽 기록 프록시 사용")}
                </label>
              </div>
            </div>
          )}

          {kind !== "shell" && (
            <div className="flex items-center gap-3">
              <div className="grid gap-1.5">
                <Label className="text-xs">{tr("Timeout (ms, empty = default)", "타임아웃 (ms, 비워 두면 기본값)")}</Label>
                <Input type="number" className="w-32" value={ex.timeout_ms} onChange={(e) => setEx({ ...ex, timeout_ms: e.target.value })} />
              </div>
            </div>
          )}

          {kind !== "shell" && (
            <div className="grid gap-1.5">
              <Label className="text-xs">
                {tr("Parameter JSON Schema", "파라미터 JSON Schema")}
                {kind === "http"
                  ? tr(" (required for http tools, must include properties)", " (http 도구 필수, properties 포함)")
                  : tr(" (empty = a thin {args} shell is generated automatically)", " (비워 두면 기본 {args} 스키마 자동 생성)")}
              </Label>
              <Textarea className="font-mono text-xs" rows={4} value={schemaText}
                placeholder={'{"type":"object","properties":{"target":{"type":"string"}},"required":["target"]}'}
                onChange={(e) => setSchemaText(e.target.value)} />
            </div>
          )}

          {isNew ? (
            <div className="grid gap-1.5">
              <Label className="text-muted-foreground text-xs">
                {tr("Initial agents (optional · manage later in Agent)", "초기 할당 Agent (선택 · 추후 Agent 메뉴에서 변경 가능)")}
              </Label>
              <div className="flex flex-wrap gap-3">
                {agents.map((a) => (
                  <label key={a.key} className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox checked={bound.includes(a.key)} onCheckedChange={() => toggleAgent(a.key)} />
                    {a.name}
                    <span className="text-muted-foreground font-mono text-xs">{a.key}</span>
                  </label>
                ))}
                {agents.length === 0 && <span className="text-muted-foreground text-xs">{tr("(no agents)", "(등록된 Agent 없음)")}</span>}
              </div>
            </div>
          ) : (
            <div className="grid gap-1.5">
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
                {bound.map((k) => {
                  const ag = agents.find((a) => a.key === k);
                  return (
                    <Badge key={k} variant="secondary" className="font-normal">
                      {ag ? ag.name : k}
                    </Badge>
                  );
                })}
                {bound.length === 0 && <span className="text-muted-foreground text-xs">{tr("(none)", "(없음)")}</span>}
              </div>
            </div>
          )}

          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={enabled} onCheckedChange={setEnabled} /> {tr("Enable", "활성화")}
            </label>
            {kind !== "shell" && (
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={deferred} onCheckedChange={setDeferred} /> {tr("deferred (enable only for many rarely-used tools)", "지연 로드 (사용 빈도가 낮은 도구에만 권장)")}
              </label>
            )}
          </div>

          {kind !== "shell" && (
            <div className="grid gap-1.5 rounded-md border p-3">
              <Label className="text-xs font-medium">{tr("Test run (uses the current form, nothing is saved)", "테스트 실행 (현재 입력값으로 시범 실행, 저장되지 않음)")}</Label>
              <Textarea className="font-mono text-xs" rows={2} value={paramsText}
                placeholder={tr('Sample params JSON, e.g. {"target":"example.com"}', '테스트 파라미터 JSON (예: {"target":"example.com"})')}
                onChange={(e) => setParamsText(e.target.value)} />
              <div>
                <Button size="sm" variant="outline" onClick={runTest} disabled={testing}>
                  <PlayIcon /> {testing ? tr("Running…", "실행 중…") : tr("Test run", "테스트 실행")}
                </Button>
              </div>
              {testResult && (
                <pre
                  className={
                    "max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2 font-mono text-xs " +
                    (testResult.is_error ? "text-destructive" : "")
                  }
                >
                  {testResult.output || tr("(no output)", "(출력 없음)")}
                </pre>
              )}
            </div>
          )}
        </div>

        <Separator />
        <div className="flex items-center gap-2 p-4">
          <Button size="sm" onClick={save} disabled={saving}>
            <SaveIcon /> {isNew ? tr("Create", "추가") : tr("Save", "저장")}
          </Button>
          {!isNew && (
            <Button
              size="sm"
              variant="outline"
              className="text-destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2Icon /> {tr("Delete", "삭제")}
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
    <AlertDialog open={deleteOpen} onOpenChange={(o) => { if (!deleting) setDeleteOpen(o); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {tr(
              `Delete custom tool "${tool?.key}"?`,
              `사용자 정의 도구 "${tool?.key}"을(를) 삭제할까요?`,
            )}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {tr(
              "This permanently removes the custom tool and all agent bindings. This action cannot be undone.",
              "이 사용자 정의 도구와 모든 Agent 바인딩이 영구 삭제됩니다. 이 작업은 되돌릴 수 없습니다.",
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>{tr("Cancel", "취소")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={deleting} onClick={del}>
            {deleting ? tr("Deleting…", "삭제 중…") : tr("Delete", "삭제")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}

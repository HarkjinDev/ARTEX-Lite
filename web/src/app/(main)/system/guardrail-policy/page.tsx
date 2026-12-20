"use client";

import * as React from "react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  GlobeIcon,
  Loader2Icon,
  LockIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
  SearchIcon,
  ServerIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  WifiOffIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { useLocale, useTr } from "@/lib/i18n";
import type { GuardrailPolicy, GuardrailPolicyResponse, MCPServer, Tool } from "@/lib/types";
import { cn } from "@/lib/utils";

type CoreToolDef = {
  key: string;
  label: string;
  description: string;
};

const CORE_RUNTIME_TOOLS: (CoreToolDef & { descriptionKo: string })[] = [
  { key: "Bash", label: "Bash", description: "Shell command execution", descriptionKo: "셸 명령어 실행" },
  { key: "shell_open", label: "shell_open", description: "Interactive shell session", descriptionKo: "대화형 셸 세션" },
  { key: "WebFetch", label: "WebFetch", description: "Direct HTTP/HTTPS fetch", descriptionKo: "직접 HTTP/HTTPS 요청" },
  { key: "Write", label: "Write", description: "Create or overwrite files", descriptionKo: "파일 생성 또는 덮어쓰기" },
  { key: "Edit", label: "Edit", description: "Modify existing files", descriptionKo: "기존 파일 수정" },
  { key: "Read", label: "Read", description: "Read local files", descriptionKo: "로컬 파일 읽기" },
];

const CORE_TOOL_KEYS_LOWER = new Set(CORE_RUNTIME_TOOLS.map((t) => t.key.toLowerCase()));

const HARD_BOUNDARY_KO: Record<string, { title: string; description: string; items?: string[] }> = {
  HARD_SCOPE_EMPTY: {
    title: "필수 Scope 강제 적용 (Fail-Closed)",
    description: "TaskScope 또는 전역 Scope 허용 목록에 승인되지 않은 모든 외부 네트워크 대상 요청을 차단합니다.",
  },
  HARD_SCOPE_VIOLATION: {
    title: "허용 범위 외 대상 차단 (Out-of-Scope Block)",
    description: "승인된 도메인, IP/CIDR 또는 포트 범위를 벗어난 요청을 모든 도구와 MCP 서버에서 차단합니다.",
  },
  HARD_DESTRUCTIVE_CMD: {
    title: "파괴적 명령 및 비밀값 보호 (Destructive & Secret Guard)",
    description: "호스트 손상 명령, 보호 경로 쓰기, 원격 스크립트 파이프 실행 및 컨테이너 비밀값 읽기를 무조건 차단합니다.",
    items: [
      "루트·시스템 디렉터리 및 ARTEX 런타임(/app/keys, /app/data, /app/artex) 재귀/강제 삭제 차단 (/bin/rm, --recursive, find -delete, shutil.rmtree 포함)",
      "파일시스템 포맷 및 디스크 초기화 차단 (mkfs, dd of=/dev/..., /dev/ 직접 쓰기, wipefs, fdisk, parted, shred)",
      "호스트 종료, 재부팅, 포크 폭탄 및 루트 재귀 chmod/chown 차단",
      "프로세스 및 방화벽 일괄 파괴 차단 (kill -9 -1, killall -9, pkill artex, iptables -F/-X)",
      "원격 스크립트 파이프 실행 차단 (curl/wget ... | sh, bash, python, perl, ruby)",
      "컨테이너 비밀값·키 유출 차단 (/app/keys/*, /proc/*/environ, printenv, env 전체 출력)",
      "보호 파일 쓰기/편집 차단 (/etc, /bin, /sbin, /usr, /boot, /lib, /sys, /proc, /dev, /app/keys, /app/artex, /app/start.sh 대상 Write/Edit)",
    ],
  },
  AUDIT_ALL_EVENTS: {
    title: "필수 감사 로그 기록 (Mandatory Audit Trail)",
    description: "모든 도구 실행, MCP 호출, Skill 로드, 예산 제한 및 정책 변경을 Guardrail 감사에 영구 기록합니다.",
  },
};

const DISABLED_MODULE_KO: Record<string, { title: string; description: string }> = {
  ASSET_SYNC: {
    title: "자산 동기화 (Asset Sync)",
    description: "외부 인증 정보와 서드파티 의존을 제거하기 위해 ScopeSentry 외부 자산 동기화 경로를 영구 차단(HTTP 403)합니다.",
  },
  EXTERNAL_NOTIFICATIONS: {
    title: "외부 알림 (External Notifications)",
    description: "취약점 및 내부 대상 데이터가 호스트 외부로 유출되지 않도록 Webhook, Email, DingTalk 알림 채널을 영구 차단(HTTP 403)합니다.",
  },
  AUTOMATIC_UPDATE_CHECK: {
    title: "자동 업데이트 확인 (Automatic Update Check)",
    description: "ARTEX Lite가 의도치 않은 외부 요청을 보내지 않도록 백그라운드 GitHub Releases API 조회를 영구 비활성화합니다.",
  },
};

function hasIgnoreCase(list: string[], value: string): boolean {
  const needle = value.toLowerCase();
  return list.some((item) => item.toLowerCase() === needle);
}

function toggleIgnoreCase(list: string[], value: string): string[] {
  const needle = value.toLowerCase();
  if (list.some((item) => item.toLowerCase() === needle)) {
    return list.filter((item) => item.toLowerCase() !== needle);
  }
  return [...list, value];
}

function splitTokens(raw: string): string[] {
  return raw
    .split(/[,\n\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeStringList(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function sameStringSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = new Set(a.map((x) => x.toLowerCase()));
  for (const item of b) {
    if (!sa.has(item.toLowerCase())) return false;
  }
  return true;
}

function sameNumberList(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  return sa.every((v, i) => v === sb[i]);
}

function ScopeTagSection({
  id,
  label,
  placeholder,
  emptyText,
  items,
  onAdd,
  onRemove,
}: {
  id: string;
  label: string;
  placeholder: string;
  emptyText: string;
  items: string[];
  onAdd: (raw: string) => boolean;
  onRemove: (item: string) => void;
}) {
  const tr = useTr();
  const [draft, setDraft] = React.useState("");

  function submit() {
    if (!draft.trim()) return;
    if (onAdd(draft)) {
      setDraft("");
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        <Badge variant="outline" className="font-mono text-[11px] font-normal">
          {items.length}
        </Badge>
      </div>
      <div className="flex gap-1.5">
        <Input
          id={id}
          className="h-8 bg-background font-mono text-xs"
          placeholder={placeholder}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
        />
        <Button type="button" size="sm" variant="outline" className="h-8 shrink-0 px-2.5" onClick={submit}>
          <PlusIcon className="size-3.5" />
          {tr("Add", "추가")}
        </Button>
      </div>
      <div className="flex min-h-8 flex-wrap items-start gap-1.5">
        {items.length === 0 ? (
          <span className="text-xs text-muted-foreground">{emptyText}</span>
        ) : (
          items.map((item) => (
            <Badge
              key={item}
              variant="secondary"
              className="gap-1 pr-1 font-mono text-xs font-normal"
            >
              <span>{item}</span>
              <button
                type="button"
                aria-label={`Remove ${item}`}
                onClick={() => onRemove(item)}
                className="rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-muted-foreground/20 hover:text-foreground"
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))
        )}
      </div>
    </div>
  );
}

export default function GuardrailPolicyPage() {
  const tr = useTr();
  const ko = useLocale() === "ko";
  const [meta, setMeta] = React.useState<GuardrailPolicyResponse | null>(null);
  const [mcpServers, setMcpServers] = React.useState<MCPServer[]>([]);
  const [registeredTools, setRegisteredTools] = React.useState<Tool[]>([]);

  const [domains, setDomains] = React.useState<string[]>([]);
  const [cidrs, setCidrs] = React.useState<string[]>([]);
  const [ports, setPorts] = React.useState<number[]>([]);
  const [blockedMCP, setBlockedMCP] = React.useState<string[]>([]);
  const [blockedTools, setBlockedTools] = React.useState<string[]>([]);

  const [toolQuery, setToolQuery] = React.useState("");
  const [blockedToolsOnly, setBlockedToolsOnly] = React.useState(false);
  const [defaultsOpen, setDefaultsOpen] = React.useState(false);

  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  const applyPolicy = React.useCallback((p: GuardrailPolicy) => {
    setDomains(normalizeStringList(p.global_allowed_domains ?? []));
    setCidrs(normalizeStringList(p.global_allowed_cidrs ?? []));
    setPorts([...(p.global_allowed_ports ?? [])].sort((a, b) => a - b));
    setBlockedMCP(normalizeStringList(p.blocked_mcp_servers ?? []));
    setBlockedTools(normalizeStringList(p.blocked_tools ?? []));
  }, []);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const [polRes, mcps, tools] = await Promise.all([
        api.guardrailPolicy(),
        api.mcpServers().catch(() => [] as MCPServer[]),
        api.tools().catch(() => [] as Tool[]),
      ]);
      setMeta(polRes);
      applyPolicy(polRes.policy);
      setMcpServers(mcps);
      setRegisteredTools(tools);
    } catch (e) {
      toast.error(`Failed to load guardrail policy: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, [applyPolicy]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const dirty = React.useMemo(() => {
    if (!meta) return false;
    const p = meta.policy;
    return (
      !sameStringSet(domains, p.global_allowed_domains ?? []) ||
      !sameStringSet(cidrs, p.global_allowed_cidrs ?? []) ||
      !sameNumberList(ports, p.global_allowed_ports ?? []) ||
      !sameStringSet(blockedMCP, p.blocked_mcp_servers ?? []) ||
      !sameStringSet(blockedTools, p.blocked_tools ?? [])
    );
  }, [meta, domains, cidrs, ports, blockedMCP, blockedTools]);

  function addDomains(raw: string): boolean {
    const tokens = splitTokens(raw).map((d) => d.toLowerCase().replace(/^\*\./, "").replace(/\.+$/, ""));
    if (tokens.length === 0) return false;
    setDomains((prev) => normalizeStringList([...prev, ...tokens]));
    return true;
  }

  function addCidrs(raw: string): boolean {
    const tokens = splitTokens(raw);
    if (tokens.length === 0) return false;
    setCidrs((prev) => normalizeStringList([...prev, ...tokens]));
    return true;
  }

  function addPorts(raw: string): boolean {
    const tokens = splitTokens(raw);
    if (tokens.length === 0) return false;
    const parsed: number[] = [];
    for (const token of tokens) {
      if (!/^\d+$/.test(token)) {
        toast.error(`Invalid port: "${token}" (must be 1–65535)`);
        return false;
      }
      const n = Number(token);
      if (n < 1 || n > 65535) {
        toast.error(`Port out of range (1–65535): ${n}`);
        return false;
      }
      parsed.push(n);
    }
    setPorts((prev) => Array.from(new Set([...prev, ...parsed])).sort((a, b) => a - b));
    return true;
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const payload: GuardrailPolicy = {
        enforce_task_scope: true,
        block_destructive_commands: true,
        audit_all_events: true,
        global_allowed_domains: domains,
        global_allowed_cidrs: cidrs,
        global_allowed_ports: ports,
        default_max_task_duration_sec: 0,
        default_task_budget_tokens: 0,
        default_task_budget_turns: 0,
        blocked_tools: blockedTools,
        blocked_mcp_servers: blockedMCP,
      };
      const saved = await api.saveGuardrailPolicy(payload);
      setMeta(saved);
      applyPolicy(saved.policy);
      toast.success("Guardrail policy saved");
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  const registeredMcpNamesLower = React.useMemo(
    () => new Set(mcpServers.map((s) => s.name.toLowerCase())),
    [mcpServers],
  );
  const extraBlockedMCP = React.useMemo(
    () => blockedMCP.filter((name) => !registeredMcpNamesLower.has(name.toLowerCase())),
    [blockedMCP, registeredMcpNamesLower],
  );

  const nonCoreRegisteredTools = React.useMemo(
    () => registeredTools.filter((t) => !CORE_TOOL_KEYS_LOWER.has(t.key.toLowerCase())),
    [registeredTools],
  );

  const filteredTools = React.useMemo(() => {
    const q = toolQuery.trim().toLowerCase();
    return nonCoreRegisteredTools.filter((t) => {
      if (blockedToolsOnly && !hasIgnoreCase(blockedTools, t.key)) return false;
      if (!q) return true;
      return t.key.toLowerCase().includes(q) || (t.description ?? "").toLowerCase().includes(q);
    });
  }, [nonCoreRegisteredTools, toolQuery, blockedToolsOnly, blockedTools]);

  const blockedMcpCount = React.useMemo(
    () => mcpServers.filter((s) => hasIgnoreCase(blockedMCP, s.name)).length + extraBlockedMCP.length,
    [mcpServers, blockedMCP, extraBlockedMCP],
  );

  const hardBoundaries = meta?.hard_boundaries ?? [];
  const disabledModules = meta?.disabled_external_modules ?? [];

  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
              <ShieldAlertIcon className="size-5" />
              {tr("Guardrail Policy", "Guardrail 정책")}
            </h1>
            {dirty && (
              <Badge variant="outline" className="border-amber-500/50 text-amber-600 dark:text-amber-400">
                {tr("Unsaved changes", "저장되지 않은 변경")}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {tr(
              "Manage global scope allowlists and block specific MCP servers or tools across all agents. Changes are recorded in Guardrail Audit.",
              "전역 허용 Scope를 관리하고 모든 Agent에 대해 특정 MCP 서버 또는 도구를 일괄 차단합니다. 변경 내역은 Guardrail 감사에 기록됩니다.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!dirty || saving}
            onClick={() => {
              if (meta) {
                applyPolicy(meta.policy);
                toast.info(tr("Changes discarded", "변경 사항을 취소했습니다"));
              }
            }}
          >
            <RotateCcwIcon />
            {tr("Discard", "되돌리기")}
          </Button>
          <Button size="sm" disabled={loading || saving} onClick={() => void save()}>
            {saving ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
            {saving ? tr("Saving…", "저장 중…") : tr("Save policy", "정책 저장")}
          </Button>
        </div>
      </div>

      {/* 1. Global Scope Allowlist */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <GlobeIcon className="size-4 text-muted-foreground" />
                {tr("Global Scope Allowlist", "전역 Scope 허용 목록")}
              </CardTitle>
              <CardDescription className="mt-1">
                {tr(
                  "Targets always permitted in addition to each task's own scope. When both are empty, outbound network targets are blocked.",
                  "각 작업의 Scope 외에 항상 허용할 대상입니다. 작업 Scope와 전역 목록이 모두 비어 있으면 외부 네트워크 요청이 차단됩니다.",
                )}
              </CardDescription>
            </div>
            <Badge variant="outline" className="font-normal">
              {tr(
                `${domains.length + cidrs.length} target(s) · ${ports.length === 0 ? "All ports" : `${ports.length} port(s)`}`,
                `대상 ${domains.length + cidrs.length}개 · ${ports.length === 0 ? "전체 포트" : `포트 ${ports.length}개`}`,
              )}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <ScopeTagSection
            id="gp-domains"
            label={tr("Domains", "도메인")}
            placeholder={tr("e.g. lab.local", "예: lab.local")}
            emptyText={tr("No domains configured", "등록된 도메인 없음")}
            items={domains}
            onAdd={addDomains}
            onRemove={(item) => setDomains((prev) => prev.filter((x) => x !== item))}
          />
          <ScopeTagSection
            id="gp-cidrs"
            label="IP / CIDR"
            placeholder={tr("e.g. 192.168.50.0/24", "예: 192.168.50.0/24")}
            emptyText={tr("No IPs or CIDRs configured", "등록된 IP / CIDR 없음")}
            items={cidrs}
            onAdd={addCidrs}
            onRemove={(item) => setCidrs((prev) => prev.filter((x) => x !== item))}
          />
          <ScopeTagSection
            id="gp-ports"
            label={tr("Ports", "포트")}
            placeholder={tr("e.g. 80, 443", "예: 80, 443")}
            emptyText={tr("All ports allowed when empty", "비어 있으면 전체 포트 허용")}
            items={ports.map(String)}
            onAdd={addPorts}
            onRemove={(item) => setPorts((prev) => prev.filter((p) => String(p) !== item))}
          />
        </CardContent>
      </Card>

      {/* 2. MCP Guardrail */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ServerIcon className="size-4 text-muted-foreground" />
                {tr("MCP Guardrail", "MCP 차단 정책")}
              </CardTitle>
              <CardDescription className="mt-1">
                {tr(
                  "Globally block MCP servers across all agents, overriding individual agent bindings.",
                  "개별 Agent 설정보다 우선하여 모든 Agent에서 특정 MCP 서버 호출을 전역 차단합니다.",
                )}
              </CardDescription>
            </div>
            <Badge
              variant={blockedMcpCount > 0 ? "destructive" : "outline"}
              className="font-normal"
            >
              {tr(`${blockedMcpCount} blocked`, `${blockedMcpCount}개 차단`)}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {mcpServers.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              {tr("No MCP servers registered yet.", "등록된 MCP 서버가 없습니다.")}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {mcpServers.map((s) => {
                const blocked = hasIgnoreCase(blockedMCP, s.name);
                return (
                  <div
                    key={s.id}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-lg border p-3.5 transition-colors",
                      blocked ? "border-destructive/50 bg-destructive/5" : "bg-card",
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-medium text-sm">{s.name}</span>
                        <Badge variant="outline" className="text-[10px] uppercase">
                          {s.transport}
                        </Badge>
                        {blocked && (
                          <Badge variant="destructive" className="text-[10px]">
                            {tr("Blocked", "차단됨")}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {s.tools && s.tools.length > 0 ? tr(`${s.tools.length} tools`, `도구 ${s.tools.length}개`) : tr("No tools discovered", "검색된 도구 없음")}
                        {!s.enabled ? tr(" · Disabled in MCP", " · MCP 비활성화됨") : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Label htmlFor={`mcp-block-${s.id}`} className="text-xs text-muted-foreground">
                        {tr("Block", "차단")}
                      </Label>
                      <Switch
                        id={`mcp-block-${s.id}`}
                        checked={blocked}
                        onCheckedChange={() => setBlockedMCP((prev) => toggleIgnoreCase(prev, s.name))}
                        aria-label={`Block MCP server ${s.name}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {extraBlockedMCP.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-muted-foreground">{tr("Unregistered blocked entries:", "미등록 차단 항목:")}</span>
              {extraBlockedMCP.map((name) => (
                <Badge key={name} variant="destructive" className="gap-1 pr-1 font-mono text-xs font-normal">
                  <span>{name}</span>
                  <button
                    type="button"
                    aria-label={`Remove blocked MCP ${name}`}
                    onClick={() => setBlockedMCP((prev) => toggleIgnoreCase(prev, name))}
                    className="rounded-sm p-0.5 hover:bg-black/20"
                  >
                    <XIcon className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. Tools Guardrail */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <WrenchIcon className="size-4 text-muted-foreground" />
                {tr("Tools Guardrail", "Tools 차단 정책")}
              </CardTitle>
              <CardDescription className="mt-1">
                {tr(
                  "Globally block core runtime tools or registered system/custom tools across all agents.",
                  "모든 Agent에 대해 핵심 런타임 도구 또는 등록된 시스템/사용자 도구를 전역 차단합니다.",
                )}
              </CardDescription>
            </div>
            <Badge
              variant={blockedTools.length > 0 ? "destructive" : "outline"}
              className="font-normal"
            >
              {tr(`${blockedTools.length} blocked`, `${blockedTools.length}개 차단`)}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {blockedTools.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
              <span className="mr-1 text-xs font-medium text-destructive">{tr("Blocked tools:", "차단된 도구:")}</span>
              {blockedTools.map((toolKey) => (
                <Badge key={toolKey} variant="destructive" className="gap-1 pr-1 font-mono text-xs font-normal">
                  <span>{toolKey}</span>
                  <button
                    type="button"
                    aria-label={`Unblock tool ${toolKey}`}
                    onClick={() => setBlockedTools((prev) => toggleIgnoreCase(prev, toolKey))}
                    className="rounded-sm p-0.5 hover:bg-black/20"
                  >
                    <XIcon className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}

          {/* Core runtime tools */}
          <div className="space-y-2.5">
            <div>
              <h3 className="text-sm font-medium">{tr("Core runtime tools", "핵심 런타임 도구")}</h3>
              <p className="text-xs text-muted-foreground">
                {tr("Built-in execution primitives available to agents at runtime.", "런타임에 Agent가 사용하는 기본 실행 도구")}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {CORE_RUNTIME_TOOLS.map((t) => {
                const blocked = hasIgnoreCase(blockedTools, t.key);
                return (
                  <label
                    key={t.key}
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/40",
                      blocked && "border-destructive/50 bg-destructive/5",
                    )}
                  >
                    <Checkbox
                      checked={blocked}
                      onCheckedChange={() => setBlockedTools((prev) => toggleIgnoreCase(prev, t.key))}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <code className="font-mono text-xs font-medium">{t.label}</code>
                        {blocked && (
                          <Badge variant="destructive" className="text-[10px]">
                            {tr("Blocked", "차단됨")}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{ko ? t.descriptionKo : t.description}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <Separator />

          {/* Registered system & custom tools */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium">{tr("Registered tools", "등록된 도구")}</h3>
                <p className="text-xs text-muted-foreground">
                  {tr(
                    `System and custom tools (${filteredTools.length} / ${nonCoreRegisteredTools.length} shown).`,
                    `시스템 및 사용자 정의 도구 (${filteredTools.length} / ${nonCoreRegisteredTools.length}개 표시)`,
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={blockedToolsOnly ? "secondary" : "outline"}
                  className="h-8 text-xs"
                  onClick={() => setBlockedToolsOnly((v) => !v)}
                >
                  {tr("Blocked only", "차단 항목만")}
                </Button>
                <div className="relative w-60">
                  <SearchIcon className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="h-8 pl-8 text-xs"
                    placeholder={tr("Search tools…", "도구 검색…")}
                    value={toolQuery}
                    onChange={(e) => setToolQuery(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {filteredTools.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                {tr("No tools match the current filter.", "현재 필터와 일치하는 도구가 없습니다.")}
              </div>
            ) : (
              <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {filteredTools.map((t) => {
                  const blocked = hasIgnoreCase(blockedTools, t.key);
                  return (
                    <label
                      key={t.key}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 transition-colors hover:bg-muted/40",
                        blocked && "border-destructive/50 bg-destructive/5",
                      )}
                    >
                      <Checkbox
                        checked={blocked}
                        onCheckedChange={() => setBlockedTools((prev) => toggleIgnoreCase(prev, t.key))}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <code className="truncate font-mono text-xs font-medium">{t.key}</code>
                          {!t.system && (
                            <Badge variant="outline" className="text-[10px]">
                              custom
                            </Badge>
                          )}
                        </div>
                        {t.description && (
                          <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                            {t.description}
                          </p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 4. Collapsible Immutable Safety Defaults */}
      <div className="rounded-xl border bg-card">
        <button
          type="button"
          onClick={() => setDefaultsOpen((v) => !v)}
          aria-expanded={defaultsOpen}
          className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-muted/40"
        >
          <div className="flex flex-wrap items-center gap-2">
            <LockIcon className="size-4 text-muted-foreground" />
            <span className="text-sm font-medium">{tr("Immutable Safety Defaults", "불변 안전 기본값 (Immutable Safety Defaults)")}</span>
            <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
              {tr(
                `${hardBoundaries.length} hard rules · ${disabledModules.length} offline blocks`,
                `강제 규칙 ${hardBoundaries.length}개 · 오프라인 차단 ${disabledModules.length}개`,
              )}
            </Badge>
          </div>
          {defaultsOpen ? (
            <ChevronDownIcon className="size-4 text-muted-foreground" />
          ) : (
            <ChevronRightIcon className="size-4 text-muted-foreground" />
          )}
        </button>

        {defaultsOpen && (
          <div className="space-y-5 border-t px-5 py-4">
            {/* Hard Rules */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldCheckIcon className="size-4 text-muted-foreground" />
                <h3 className="text-sm font-medium">{tr("Hard Rules", "강제 규칙 (Hard Rules)")}</h3>
                <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
                  {hardBoundaries.length}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {tr(
                    "Enforced before every tool or MCP call and cannot be disabled.",
                    "모든 도구 및 MCP 호출 전에 강제 검사되며 비활성화할 수 없습니다.",
                  )}
                </span>
              </div>
              <div className="flex flex-col gap-2.5">
                {hardBoundaries.map((b) => {
                  const koRule = ko ? HARD_BOUNDARY_KO[b.id] : undefined;
                  const title = koRule?.title ?? b.title;
                  const description = koRule?.description ?? b.description;
                  const items = koRule?.items ?? b.items;
                  return (
                    <div key={b.id} className="space-y-1.5 rounded-lg border bg-muted/20 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium">{title}</p>
                        <Badge variant="secondary" className="text-[10px] font-normal">
                          {tr("Always on", "항상 적용")}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">{description}</p>
                      {items && items.length > 0 && (
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                          {items.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {disabledModules.length > 0 && (
              <>
                <Separator />

                {/* Offline Blocks */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <WifiOffIcon className="size-4 text-muted-foreground" />
                    <h3 className="text-sm font-medium">{tr("Offline Blocks", "오프라인 차단 모듈 (Offline Blocks)")}</h3>
                    <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
                      {disabledModules.length}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {tr(
                        "External network modules permanently disabled in the backend.",
                        "백엔드에서 영구 비활성화된 외부 네트워크 모듈",
                      )}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {disabledModules.map((m) => {
                      const koMod = ko ? DISABLED_MODULE_KO[m.id] : undefined;
                      return (
                        <div key={m.id} className="space-y-1 rounded-lg border border-dashed bg-muted/15 p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium">{koMod?.title ?? m.title}</p>
                            <Badge variant="outline" className="text-[10px] font-normal text-muted-foreground">
                              {tr("Disabled", "비활성")}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">{koMod?.description ?? m.description}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

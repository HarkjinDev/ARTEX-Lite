"use client";

import * as React from "react";
import Link from "next/link";
import { RefreshCwIcon, RotateCcwIcon, SaveIcon, ShieldAlertIcon } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import type { GuardrailPolicy, GuardrailPolicyResponse } from "@/lib/types";

function splitList(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parsePorts(raw: string): number[] {
  const items = splitList(raw);
  const out: number[] = [];
  for (const item of items) {
    if (!/^\d+$/.test(item)) throw new Error(`포트는 숫자여야 합니다: "${item}"`);
    const n = Number(item);
    if (n < 1 || n > 65535) throw new Error(`포트 범위(1~65535) 초과: ${n}`);
    out.push(n);
  }
  return out;
}

export default function GuardrailPolicyPage() {
  const [meta, setMeta] = React.useState<GuardrailPolicyResponse | null>(null);
  const [domains, setDomains] = React.useState("");
  const [cidrs, setCidrs] = React.useState("");
  const [ports, setPorts] = React.useState("");
  const [maxDuration, setMaxDuration] = React.useState("0");
  const [budgetTokens, setBudgetTokens] = React.useState("0");
  const [budgetTurns, setBudgetTurns] = React.useState("0");
  const [blockedTools, setBlockedTools] = React.useState("");
  const [blockedMCP, setBlockedMCP] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [status, setStatus] = React.useState("");

  const applyForm = React.useCallback((p: GuardrailPolicy) => {
    setDomains((p.global_allowed_domains ?? []).join(", "));
    setCidrs((p.global_allowed_cidrs ?? []).join(", "));
    setPorts((p.global_allowed_ports ?? []).join(", "));
    setMaxDuration(String(p.default_max_task_duration_sec ?? 0));
    setBudgetTokens(String(p.default_task_budget_tokens ?? 0));
    setBudgetTurns(String(p.default_task_budget_turns ?? 0));
    setBlockedTools((p.blocked_tools ?? []).join(", "));
    setBlockedMCP((p.blocked_mcp_servers ?? []).join(", "));
  }, []);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.guardrailPolicy();
      setMeta(res);
      applyForm(res.policy);
      setStatus("현재 적용 중인 Guardrail 정책을 조회했습니다.");
    } catch (e) {
      setStatus(`조회 실패: ${(e as Error).message}`);
      toast.error(`정책 조회 실패: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, [applyForm]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const dur = Number(maxDuration);
      const tok = Number(budgetTokens);
      const turns = Number(budgetTurns);
      if (!Number.isInteger(dur) || dur < 0) throw new Error("최대 작업 시간은 0 이상의 정수여야 합니다.");
      if (!Number.isInteger(tok) || tok < 0) throw new Error("토큰 예산은 0 이상의 정수여야 합니다.");
      if (!Number.isInteger(turns) || turns < 0) throw new Error("턴 예산은 0 이상의 정수여야 합니다.");

      const payload: GuardrailPolicy = {
        enforce_task_scope: true,
        block_destructive_commands: true,
        audit_all_events: true,
        global_allowed_domains: splitList(domains),
        global_allowed_cidrs: splitList(cidrs),
        global_allowed_ports: parsePorts(ports),
        default_max_task_duration_sec: dur,
        default_task_budget_tokens: tok,
        default_task_budget_turns: turns,
        blocked_tools: splitList(blockedTools),
        blocked_mcp_servers: splitList(blockedMCP),
      };
      const saved = await api.saveGuardrailPolicy(payload);
      setMeta(saved);
      applyForm(saved.policy);
      setStatus("정책을 저장했고 Guardrail Audit 원장에 기록했습니다.");
      toast.success("Guardrail 정책이 저장되었습니다.");
    } catch (e) {
      const msg = (e as Error).message;
      setStatus(`저장 실패: ${msg}`);
      toast.error(`저장 실패: ${msg}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <ShieldAlertIcon className="size-5" />
            Guardrail Policy
          </h1>
          <p className="text-sm text-muted-foreground">
            범위 중심 에이전트 하네스 정책을 관리합니다. 불변 하드 경계는 해제할 수 없으며, 모든 변경은 감사 원장에 기록됩니다.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href="/system/guardrail-audit">Guardrail Audit 보기</Link>
          </Button>
          <Button size="sm" variant="outline" disabled={loading || saving} onClick={() => void load()}>
            <RefreshCwIcon className={loading ? "animate-spin" : undefined} />
            재조회
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!meta || saving}
            onClick={() => {
              if (meta) {
                applyForm(meta.policy);
                setStatus("편집을 취소하고 이전 적용값으로 복원했습니다.");
              }
            }}
          >
            <RotateCcwIcon />
            편집 취소
          </Button>
          <Button size="sm" disabled={loading || saving} onClick={() => void save()}>
            <SaveIcon />
            {saving ? "저장 중…" : "정책 저장"}
          </Button>
        </div>
      </div>

      {status && (
        <p role="status" className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          {status}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">불변 하드 경계 (Immutable Hard Boundaries)</CardTitle>
          <CardDescription>코드 수준에서 항상 강제되며 정책 편집으로 해제할 수 없습니다.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {(meta?.hard_boundaries ?? []).map((b) => (
            <div key={b.id} className="space-y-1 rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{b.title}</span>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {b.id}
                </Badge>
                <Badge variant="outline" className="ml-auto text-[10px]">
                  해제 불가
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">{b.description}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">전역 허용 범위 (Global Scope Allowlist)</CardTitle>
          <CardDescription>
            개별 Task의 TaskScope에 더해 항상 허용할 로컬/테스트 랩 범위를 지정합니다. 둘 다 비어 있으면 네트워크 호출은 Fail-Closed 차단됩니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="gp-domains">Allowed Domains (쉼표 또는 줄바꿈)</Label>
            <Textarea
              id="gp-domains"
              rows={3}
              className="font-mono text-xs"
              placeholder="lab.local, target.internal"
              value={domains}
              onChange={(e) => setDomains(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="gp-cidrs">Allowed IP / CIDR (쉼표 또는 줄바꿈)</Label>
            <Textarea
              id="gp-cidrs"
              rows={3}
              className="font-mono text-xs"
              placeholder="127.0.0.1/32, 192.168.50.0/24"
              value={cidrs}
              onChange={(e) => setCidrs(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="gp-ports">Allowed Ports (비워두면 전체 포트 허용)</Label>
            <Textarea
              id="gp-ports"
              rows={3}
              className="font-mono text-xs"
              placeholder="80, 443, 8080"
              value={ports}
              onChange={(e) => setPorts(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">도구·MCP 추가 차단 및 기본 작업 예산</CardTitle>
          <CardDescription>특정 도구나 MCP 서버를 전역 차단하거나 작업 기본 한도를 설정합니다(0 = 무제한).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="gp-blocked-tools">추가 차단 도구 (Tool Keys)</Label>
              <Input
                id="gp-blocked-tools"
                className="font-mono text-xs"
                placeholder="예: shell_open, WebFetch"
                value={blockedTools}
                onChange={(e) => setBlockedTools(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="gp-blocked-mcp">추가 차단 MCP 서버</Label>
              <Input
                id="gp-blocked-mcp"
                className="font-mono text-xs"
                placeholder="예: browser"
                value={blockedMCP}
                onChange={(e) => setBlockedMCP(e.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="gp-duration">기본 최대 작업 시간 (초)</Label>
              <Input
                id="gp-duration"
                type="number"
                min={0}
                value={maxDuration}
                onChange={(e) => setMaxDuration(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="gp-tokens">기본 작업 토큰 예산</Label>
              <Input
                id="gp-tokens"
                type="number"
                min={0}
                value={budgetTokens}
                onChange={(e) => setBudgetTokens(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="gp-turns">기본 작업 턴 예산</Label>
              <Input
                id="gp-turns"
                type="number"
                min={0}
                value={budgetTurns}
                onChange={(e) => setBudgetTurns(e.target.value)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">오프라인 안전 모드 · 비활성화된 외부 모듈</CardTitle>
          <CardDescription>ARTEX Lite 백엔드에서 기본적으로 차단된 외부 네트워크 기능입니다.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {(meta?.disabled_external_modules ?? []).map((item) => (
            <Badge key={item} variant="secondary">
              {item} · 차단됨
            </Badge>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

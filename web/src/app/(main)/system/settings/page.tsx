"use client";

import * as React from "react";
import Link from "next/link";

import { CpuIcon, KeyboardIcon, ShieldAlertIcon } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { CHAT_SEND_MODE_OPTIONS, type ChatSendMode, setChatSendMode, useChatSendMode } from "@/lib/chat-send-mode";
import type { Settings } from "@/lib/types";

import { NoiseProfileCard } from "./noise-profile-card";

export default function SystemSettingsPage() {
  const [loaded, setLoaded] = React.useState(false);
  const [workers, setWorkers] = React.useState("3");
  const [savingWorkers, setSavingWorkers] = React.useState(false);
  const [injectPlanner, setInjectPlanner] = React.useState(true);
  const [injectWorker, setInjectWorker] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const sendMode = useChatSendMode();

  const apply = React.useCallback((s: Settings) => {
    setWorkers(String(s.workers ?? 3));
    setInjectPlanner(s.constraints_inject_planner !== false);
    setInjectWorker(s.constraints_inject_worker !== false);
  }, []);

  React.useEffect(() => {
    api
      .settings()
      .then(apply)
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, [apply]);

  const saveWorkers = () => {
    const n = Number(workers);
    if (!Number.isInteger(n) || n <= 0) {
      toast.error("동시 워커 수는 1 이상의 정수여야 합니다.");
      return;
    }
    setSavingWorkers(true);
    api
      .setSettings({ workers: n })
      .then((s) => {
        apply(s);
        toast.success("동시 워커 수를 저장했습니다 (이후 시작되는 작업에 적용).");
      })
      .catch((e) => toast.error("저장 실패: " + (e as Error).message))
      .finally(() => setSavingWorkers(false));
  };

  const toggleConstraintScope = (target: "planner" | "worker", v: boolean) => {
    if (target === "planner") setInjectPlanner(v);
    else setInjectWorker(v);
    setSaving(true);
    api
      .setSettings(target === "planner" ? { constraints_inject_planner: v } : { constraints_inject_worker: v })
      .then(apply)
      .catch((e) => {
        if (target === "planner") setInjectPlanner(!v);
        else setInjectWorker(!v);
        toast.error("저장 실패: " + (e as Error).message);
      })
      .finally(() => setSaving(false));
  };

  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">System Settings</h1>
          <p className="text-sm text-muted-foreground">
            ARTEX Lite 로컬 실행에 필요한 핵심 설정만 제공합니다. 실행 범위와 차단 정책은 Guardrail Policy에서 관리합니다.
          </p>
        </div>
        <Button size="sm" variant="outline" asChild>
          <Link href="/system/guardrail-policy">Guardrail Policy 이동</Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
        <Badge variant="outline">단일 로컬 사용자 · 루프백 전용</Badge>
        <Badge variant="outline">오프라인 안전 모드</Badge>
        <span>외부 웹 검색, 외부 알림 채널, Asset Sync, 자동 업데이트 체크는 백엔드에서 비활성화되어 있습니다.</span>
      </div>

      <div className="grid gap-4 md:grid-cols-2 md:gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CpuIcon className="size-4" />
              Work concurrency · worker agent count
            </CardTitle>
            <CardDescription>
              작업당 동시에 실행되는 Worker 에이전트 수입니다(기본 3). 로컬 LLM(Ollama) 환경에서는 1~2로 낮추면 안정적입니다.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-2">
            <Input
              type="number"
              min={1}
              className="w-32 font-mono text-sm"
              placeholder="3"
              value={workers}
              disabled={!loaded || savingWorkers}
              onChange={(e) => setWorkers(e.target.value)}
            />
            <Button onClick={saveWorkers} disabled={!loaded || savingWorkers}>
              Save
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyboardIcon className="size-4" />
              Chat input send key binding
            </CardTitle>
            <CardDescription>
              Chat 및 Task 메인 에이전트 입력창의 전송 단축키를 설정합니다(브라우저 로컬 저장).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-4">
            <Label htmlFor="chat-send-mode" className="text-sm font-normal text-muted-foreground">
              Send mode
            </Label>
            <Select value={sendMode} onValueChange={(v) => setChatSendMode(v as ChatSendMode)}>
              <SelectTrigger id="chat-send-mode" className="w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHAT_SEND_MODE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlertIcon className="size-4" />
              Operation constraint injection
            </CardTitle>
            <CardDescription>
              각 Task에 등록된 운영 제약(Operation constraints)을 Planner/Worker 시스템 프롬프트에 자동 주입합니다.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="inject-planner" className="text-sm font-normal">
                Planner 프롬프트 주입
              </Label>
              <Switch
                id="inject-planner"
                checked={injectPlanner}
                disabled={!loaded || saving}
                onCheckedChange={(v) => toggleConstraintScope("planner", v)}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="inject-worker" className="text-sm font-normal">
                Worker 프롬프트 주입
              </Label>
              <Switch
                id="inject-worker"
                checked={injectWorker}
                disabled={!loaded || saving}
                onCheckedChange={(v) => toggleConstraintScope("worker", v)}
              />
            </div>
          </CardContent>
        </Card>

        <NoiseProfileCard />
      </div>
    </div>
  );
}

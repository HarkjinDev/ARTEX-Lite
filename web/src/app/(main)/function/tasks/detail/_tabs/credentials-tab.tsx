"use client";

import * as React from "react";

import { PlusIcon, TrashIcon } from "lucide-react";

import { InfoHint } from "@/components/info-hint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { useTr } from "@/lib/i18n";
import type { TaskCredential } from "@/lib/types";
import { setVisibleInterval } from "@/lib/polling";

// Credentials tab (#3): the task's test accounts — user-declared (program alias
// accounts) and agent-recorded (accounts the workers registered themselves).
// Passwords are masked server-side and never sent to the browser.
export function CredentialsTab({ taskId }: { taskId: string }) {
  const tr = useTr();
  const [items, setItems] = React.useState<TaskCredential[] | null>(null);
  const [error, setError] = React.useState("");
  const [domain, setDomain] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [note, setNote] = React.useState("");
  const [adding, setAdding] = React.useState(false);

  const load = React.useCallback(() => {
    api
      .taskCredentials(taskId)
      .then((r) => {
        setItems(r);
        setError("");
      })
      .catch((e) => setError((e as Error).message));
  }, [taskId]);

  React.useEffect(() => {
    load();
    // Agent runs can record credentials mid-task; a light poll keeps the tab current.
    const stopPolling = setVisibleInterval(load, 15000);
    return stopPolling;
  }, [load]);

  async function add() {
    if (!domain.trim() || !username.trim()) return;
    setAdding(true);
    try {
      await api.addTaskCredential(taskId, {
        domain: domain.trim(),
        username: username.trim(),
        password, // empty = "agent generates and records it"
        note: note.trim(),
      });
      setDomain("");
      setUsername("");
      setPassword("");
      setNote("");
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(false);
    }
  }

  async function remove(id: number) {
    try {
      await api.deleteTaskCredential(taskId, id);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {tr("Test accounts", "테스트 계정")}
          <InfoHint
            text={tr(
              "Test accounts for this task. Entries with an empty password mean the agent registers that account and records it. Agent-recorded accounts appear here automatically.",
              "이 작업에서 사용할 테스트 계정입니다. 비밀번호를 비워 두면 Agent가 직접 가입 후 기록하며, Agent가 생성한 계정도 자동으로 표시됩니다.",
            )}
          />
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error ? <p className="text-destructive text-sm">{error}</p> : null}
        {items === null ? (
          <Skeleton className="h-24 w-full" />
        ) : items.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{tr("No test accounts", "테스트 계정이 없습니다")}</EmptyTitle>
              <EmptyDescription>
                {tr(
                  "Add one below, or declare them when creating the task — the agent reuses them for authenticated testing.",
                  "아래에서 추가하거나 작업 생성 시 지정하면 Agent가 인증 테스트에 재사용합니다.",
                )}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex flex-col divide-y">
            {items.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <code className="text-sm font-medium">{c.domain}</code>
                <span className="text-muted-foreground text-sm">{c.username}</span>
                <Badge variant={c.source === "agent" ? "secondary" : "outline"}>
                  {c.source === "agent" ? tr("agent-recorded", "Agent 기록") : tr("declared", "사용자 등록")}
                </Badge>
                <div className="ml-auto flex items-center gap-1">
                  <code className="max-w-40 truncate rounded bg-muted px-2 py-0.5 text-sm">
                    {c.password === "" ? tr("— agent generates —", "— Agent 자동 생성 —") : tr("stored, hidden", "저장됨 (숨김)")}
                  </code>
                  <Button size="icon" variant="ghost" className="size-7" aria-label={tr("Delete credential", "계정 삭제")} onClick={() => remove(c.id)}>
                    <TrashIcon />
                  </Button>
                </div>
                {c.note ? <p className="text-muted-foreground w-full text-xs">{c.note}</p> : null}
              </div>
            ))}
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <Input placeholder={tr("domain (e.g. target.example.com)", "도메인 (예: target.example.com)")} value={domain} onChange={(e) => setDomain(e.target.value)} />
          <Input placeholder={tr("email or username", "이메일 또는 사용자명")} value={username} onChange={(e) => setUsername(e.target.value)} />
          <Input
            placeholder={tr("password (empty = agent generates)", "비밀번호 (비워 두면 Agent 생성)")}
            type="text"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button variant="outline" disabled={adding || !domain.trim() || !username.trim()} onClick={add}>
            <PlusIcon /> {tr("Add", "추가")}
          </Button>
          <Input className="sm:col-span-4" placeholder={tr("note (optional, e.g. program alias account)", "메모 (선택)")} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </CardContent>
    </Card>
  );
}

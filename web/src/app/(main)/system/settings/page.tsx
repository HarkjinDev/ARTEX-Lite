"use client";

import * as React from "react";

import { CpuIcon, KeyboardIcon, ShieldAlertIcon } from "lucide-react";
import { toast } from "sonner";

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
      toast.error("Worker concurrency must be an integer of 1 or greater.");
      return;
    }
    setSavingWorkers(true);
    api
      .setSettings({ workers: n })
      .then((s) => {
        apply(s);
        toast.success(`Worker concurrency saved (${n} per task, applies to new tasks).`);
      })
      .catch((e) => toast.error("Save failed: " + (e as Error).message))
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
        toast.error("Save failed: " + (e as Error).message);
      })
      .finally(() => setSaving(false));
  };

  return (
    <div className="flex flex-1 flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">System Settings</h1>
        <p className="text-sm text-muted-foreground">
          Runtime defaults for local execution. Scope and safety rules are configured in Guardrail Policy.
        </p>
      </div>

      <div className="grid items-start gap-4 md:grid-cols-2 md:gap-5">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CpuIcon className="size-4 text-muted-foreground" />
              Worker Concurrency
            </CardTitle>
            <CardDescription>
              Maximum Worker agents running in parallel per task (default 3). Lower to 1–2 for local Ollama models.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-2">
            <Input
              id="worker-concurrency"
              type="number"
              min={1}
              className="w-28 font-mono text-sm tabular-nums"
              placeholder="3"
              value={workers}
              disabled={!loaded || savingWorkers}
              onChange={(e) => setWorkers(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  saveWorkers();
                }
              }}
            />
            <span className="text-xs text-muted-foreground">workers / task</span>
            <Button size="sm" className="ml-auto" onClick={saveWorkers} disabled={!loaded || savingWorkers}>
              Save
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyboardIcon className="size-4 text-muted-foreground" />
              Chat Send Shortcut
            </CardTitle>
            <CardDescription>
              Keyboard shortcut for sending messages in Chat and Task consoles (saved locally in this browser).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <Label htmlFor="chat-send-mode" className="text-sm font-normal text-muted-foreground">
              Send mode
            </Label>
            <Select value={sendMode} onValueChange={(v) => setChatSendMode(v as ChatSendMode)}>
              <SelectTrigger id="chat-send-mode" className="w-full sm:w-72">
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
              <ShieldAlertIcon className="size-4 text-muted-foreground" />
              Operation Constraint Injection
            </CardTitle>
            <CardDescription>
              Automatically inject each task&apos;s operation constraints into Planner and Worker system prompts.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="inject-planner" className="text-sm font-normal">
                Inject into Planner prompt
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
                Inject into Worker prompt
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

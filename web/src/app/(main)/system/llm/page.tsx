"use client";

import * as React from "react";

import {
  ChevronDownIcon,
  ChevronRightIcon,
  Loader2Icon,
  PlugZapIcon,
  PlusIcon,
  RefreshCwIcon,
  SaveIcon,
  StarIcon,
  Trash2Icon,
  ZapIcon,
} from "lucide-react";
import { toast } from "sonner";

import { InfoHint } from "@/components/info-hint";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { useLocale, useTr } from "@/lib/i18n";
import type { LLMPoolMember, LLMPoolStatus, LLMProfile, LLMRetryOverride } from "@/lib/types";
import { cn } from "@/lib/utils";

const ZERO_RETRY_OVERRIDE: LLMRetryOverride = {
  connect: { attempts: 0, interval_ms: 0 },
  empty: { attempts: 0, interval_ms: 0 },
  stream: { attempts: 0, interval_ms: 0 },
};

const NONE = "none";
const fromStore = (v?: string) => (v ? v : NONE);
const toStore = (v: string) => (v === NONE ? "" : v);

const THINKING_TYPES: { value: string; label: string }[] = [
  { value: NONE, label: "Not sent (default)" },
  { value: "disabled", label: "Disabled" },
  { value: "enabled", label: "Enabled" },
];

const MAX_TOKENS_FIELDS: { value: string; label: string }[] = [
  { value: NONE, label: "max_tokens (default)" },
  { value: "max_completion_tokens", label: "max_completion_tokens" },
];

const MAX_TOKENS_FIELD_HINTS: Record<string, string> = {
  openai:
    "Which key carries the cap. max_tokens is the default; OpenAI reasoning models (o-series / GPT-5) require max_completion_tokens.",
  anthropic: "Only selectable for the openai format. Anthropic's field name is fixed as max_tokens.",
  "openai-responses": "Only selectable for the openai format. The Responses API's field name is fixed as max_output_tokens.",
  ollama: "Only selectable for the openai format. Ollama's field name is fixed as max_tokens.",
  openrouter: "Only selectable for the openai format. OpenRouter's field name is fixed as max_tokens.",
};

type ProfileFormat = "anthropic" | "openai" | "openai-responses" | "ollama" | "openrouter";
const OLLAMA_DOCKER_BASE_URL = "http://host.docker.internal:11434/v1";
const OPENROUTER_DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";

const EFFORT_LEVELS: { value: string; label: string }[] = [
  { value: NONE, label: "Not sent (default)" },
  { value: "low", label: "low" },
  { value: "medium", label: "medium" },
  { value: "high", label: "high" },
  { value: "xhigh", label: "xhigh" },
  { value: "max", label: "max" },
];

function cooldownText(secs: number) {
  if (secs <= 0) return "";
  if (secs < 60) return `${secs}s`;
  return `${Math.ceil(secs / 60)}min`;
}

type Health = { label: string; cls: string; hint?: string };
function healthOf(p: LLMProfile, m?: LLMPoolMember, ko = false): Health {
  if (!p.api_key_hint && p.format !== "ollama") {
    return {
      label: ko ? "API Key 미설정" : "No Key configured",
      cls: "border-muted-foreground/40 text-muted-foreground",
      hint: ko ? "API Key가 설정되지 않아 호출할 수 없습니다" : "No API Key set; cannot be called",
    };
  }
  if (m?.state === "tripped") {
    return {
      label: m.cooldown_secs > 0 ? `${ko ? "차단됨" : "Tripped"} · ${cooldownText(m.cooldown_secs)}` : ko ? "차단됨" : "Tripped",
      cls: "border-destructive/50 text-destructive",
      hint: m.last_error,
    };
  }
  if (m?.state === "degraded") {
    return {
      label: ko ? `저하됨 · ${m.fails}회 실패` : `Degraded · failed ${m.fails} times`,
      cls: "border-amber-500/50 text-amber-600 dark:text-amber-400",
      hint: m.last_error,
    };
  }
  return { label: ko ? "정상" : "Healthy", cls: "border-emerald-500/50 text-emerald-600 dark:text-emerald-400" };
}

// ─────────────────────────────────────────────────────────────────────────────
// Model profile drawer (create / edit share the same form)
// ─────────────────────────────────────────────────────────────────────────────

function ProfileSheet({
  profile,
  open,
  onOpenChange,
  onSaved,
}: {
  profile: LLMProfile | null; // null = create
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSaved: (id: string) => void;
}) {
  const tr = useTr();
  const isNew = !profile;
  const [name, setName] = React.useState("");
  const [format, setFormat] = React.useState<ProfileFormat>("anthropic");
  const [model, setModel] = React.useState("");
  const [baseUrl, setBaseUrl] = React.useState("");
  const [apiKey, setApiKey] = React.useState("");
  const [keyHint, setKeyHint] = React.useState("");
  const [cw, setCw] = React.useState("0");

  // Advanced fields (collapsed by default)
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [proxy, setProxy] = React.useState("");
  const [rps, setRps] = React.useState("0");
  const [rpm, setRpm] = React.useState("0");
  const [thinkingType, setThinkingType] = React.useState(NONE);
  const [effort, setEffort] = React.useState(NONE);
  const [priority, setPriority] = React.useState("0");
  const [poolExclude, setPoolExclude] = React.useState(false);
  const [streaming, setStreaming] = React.useState(true);
  const [maxTokens, setMaxTokens] = React.useState("0");
  const [maxTokensField, setMaxTokensField] = React.useState(NONE);
  const [sessionHeaderKey, setSessionHeaderKey] = React.useState("");
  const [userAgent, setUserAgent] = React.useState("");
  const [retry, setRetry] = React.useState<LLMRetryOverride>(ZERO_RETRY_OVERRIDE);

  const [testing, setTesting] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [models, setModels] = React.useState<string[]>([]);
  const [loadingModels, setLoadingModels] = React.useState(false);
  const [modelsOpen, setModelsOpen] = React.useState(false);
  const [modelQuery, setModelQuery] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setName(profile?.name ?? "");
    setFormat(
      profile?.format === "openai" ||
        profile?.format === "openai-responses" ||
        profile?.format === "ollama" ||
        profile?.format === "openrouter"
        ? profile.format
        : "anthropic",
    );
    setModel(profile?.model ?? "");
    setBaseUrl(profile?.base_url ?? "");
    setCw(String(profile?.context_window_k ?? 0));
    setApiKey("");
    setKeyHint(profile?.api_key_hint ?? "");

    setAdvancedOpen(false);
    setProxy(profile?.proxy ?? "");
    setRps(String(profile?.rate_per_second ?? 0));
    setRpm(String(profile?.rate_per_minute ?? 0));
    setThinkingType(fromStore(profile?.thinking_type));
    setEffort(fromStore(profile?.reasoning_effort));
    setPriority(String(profile?.priority ?? 0));
    setPoolExclude(profile?.pool_exclude ?? false);
    setStreaming(profile?.streaming ?? true);
    setMaxTokens(String(profile?.max_tokens ?? 0));
    setMaxTokensField(fromStore(profile?.max_tokens_field));
    setSessionHeaderKey(profile?.session_header_key ?? "");
    setUserAgent(profile?.user_agent ?? "");
    setRetry(profile?.retry ?? ZERO_RETRY_OVERRIDE);

    setModels([]);
    setModelsOpen(false);
    setModelQuery("");
  }, [open, profile]);

  function handleFormatChange(next: ProfileFormat) {
    setFormat(next);
    if (!isNew) return;
    if (next === "ollama" && !baseUrl.trim()) {
      setBaseUrl(OLLAMA_DOCKER_BASE_URL);
    } else if (next !== "ollama" && baseUrl.trim() === OLLAMA_DOCKER_BASE_URL) {
      setBaseUrl("");
    }
  }

  const profileId = profile ? Number(profile.id) : undefined;

  const filteredModels = React.useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    if (!q) return models;
    return models.filter((m) => m.toLowerCase().includes(q));
  }, [models, modelQuery]);

  async function loadModels() {
    if (loadingModels) return;
    setLoadingModels(true);
    setModels([]);
    setModelQuery("");
    try {
      const r = await api.fetchLLMModels(format, baseUrl, apiKey, proxy, profileId);
      if (r.ok && r.models && r.models.length > 0) {
        setModels(r.models);
        setModelsOpen(true);
        toast.success(`Loaded ${r.models.length} models`);
      } else {
        toast.error(`Failed to load models: ${r.error ?? "no models returned"}`);
      }
    } catch (e) {
      toast.error(`Error loading models: ${(e as Error).message}`);
    } finally {
      setLoadingModels(false);
    }
  }

  async function testConnection() {
    if (testing) return;
    setTesting(true);
    try {
      const r = await api.testLLM(
        format,
        model,
        baseUrl,
        apiKey,
        proxy,
        toStore(thinkingType),
        toStore(effort),
        profileId,
        streaming,
        sessionHeaderKey.trim(),
        userAgent.trim(),
      );
      if (r.ok)
        toast.success(`Connected · ${r.latency_ms ?? "?"}ms · ${r.model ?? model}`, {
          description: r.reply ? `Reply: ${r.reply}` : undefined,
        });
      else toast.error(`Connection failed: ${r.error ?? "unknown"}`);
    } catch (e) {
      toast.error(`Test error: ${(e as Error).message}`);
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    if (!name.trim() || !model.trim()) {
      toast.error("Please fill in a name and a model");
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      const { id } = await api.saveLLMProfile({
        ...(profile ? { id: Number(profile.id) } : {}),
        name: name.trim(),
        format,
        model: model.trim(),
        base_url: baseUrl.trim(),
        proxy: proxy.trim(),
        api_key: apiKey,
        rate_per_second: Number(rps) || 0,
        rate_per_minute: Number(rpm) || 0,
        context_window_k: Number(cw) || 0,
        thinking_type: toStore(thinkingType),
        reasoning_effort: toStore(effort),
        priority: Number(priority) || 0,
        pool_exclude: poolExclude,
        streaming,
        max_tokens: Math.max(0, Number(maxTokens) || 0),
        max_tokens_field: format === "openai" ? toStore(maxTokensField) : "",
        session_header_key: sessionHeaderKey.trim(),
        user_agent: userAgent.trim(),
        retry,
      });
      if (isNew) toast.success(`Created: ${name.trim()} (use "Set as active" on its card to enable it)`);
      else toast.success(profile?.is_default ? "Saved; the active profile takes effect immediately, no restart needed" : "Saved");
      onSaved(String(id));
      onOpenChange(false);
    } catch (e) {
      toast.error(`Save failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  let keyPlaceholder = format === "openrouter" ? "sk-or-v1-…" : "sk-…";
  if (format === "ollama") {
    keyPlaceholder = tr("optional — a local Ollama server runs keyless", "선택 사항 — 로컬 Ollama 서버는 키 없이 동작합니다");
  } else if (keyHint) {
    keyPlaceholder = tr(`Set (${keyHint}); leave empty to keep it`, `설정됨 (${keyHint}) · 유지하려면 비워 두세요`);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex flex-col gap-0 p-0 data-[side=right]:min-w-[420px] data-[side=right]:sm:max-w-xl"
      >
        <SheetHeader className="px-4">
          <SheetTitle className="flex items-center gap-2">
            {isNew ? tr("New model profile", "새 모델 프로필") : tr(`Edit: ${profile?.name}`, `편집: ${profile?.name}`)}
            {profile?.is_default && (
              <Badge variant="outline" className="border-amber-400/50 text-amber-500">
                {tr("Active", "활성")}
              </Badge>
            )}
          </SheetTitle>
          <SheetDescription>
            {isNew
              ? tr(
                  "New profiles are not activated automatically; use 'Set as active' on its card to enable it.",
                  "새 프로필은 자동 활성화되지 않습니다. 생성 후 카드의 '활성으로 설정'을 클릭하세요.",
                )
              : tr(
                  "Click save after editing; saving the active profile takes effect immediately for all agents.",
                  "수정 후 저장하세요. 활성 프로필은 저장 즉시 모든 Agent에 반영됩니다.",
                )}
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
          {/* Core 6 fields */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="p-name">{tr("Name", "이름")}</Label>
              <Input
                id="p-name"
                placeholder={tr("e.g. Local Ollama", "예: Local Ollama")}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label>{tr("Format", "포맷 (Format)")}</Label>
              <Select value={format} onValueChange={(v) => handleFormatChange(v as ProfileFormat)}>
                <SelectTrigger>
                  <SelectValue placeholder={tr("Select a format", "포맷 선택")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="anthropic">Anthropic</SelectItem>
                  <SelectItem value="openai">OpenAI (Chat Completions)</SelectItem>
                  <SelectItem value="openai-responses">OpenAI (Responses API)</SelectItem>
                  <SelectItem value="openrouter">OpenRouter</SelectItem>
                  <SelectItem value="ollama">{tr("Ollama (local, no key needed)", "Ollama (로컬, API Key 불필요)")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="p-model">{tr("Model", "모델 (Model)")}</Label>
            <div className="flex gap-2">
              <Input
                id="p-model"
                className="font-mono"
                placeholder={
                  format === "ollama"
                    ? "llama3.2"
                    : format === "openrouter"
                      ? "anthropic/claude-sonnet-4"
                      : "claude-opus-4-8"
                }
                value={model}
                onChange={(e) => setModel(e.target.value)}
              />
              <Popover
                open={modelsOpen}
                onOpenChange={(o) => {
                  setModelsOpen(o);
                  if (!o) setModelQuery("");
                }}
                modal
              >
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    disabled={loadingModels}
                    onClick={loadModels}
                    title="Load available models from the API"
                  >
                    {loadingModels ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
                  </Button>
                </PopoverTrigger>
                {models.length > 0 && (
                  <PopoverContent className="w-80 gap-0 p-0" align="end">
                    <div className="border-b p-1">
                      <Input
                        autoFocus
                        className="h-8 border-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
                        placeholder={`Search ${models.length} models…`}
                        value={modelQuery}
                        onChange={(e) => setModelQuery(e.target.value)}
                        spellCheck={false}
                        aria-label="Search models"
                      />
                    </div>
                    <div className="max-h-64 overflow-y-auto overscroll-contain p-1">
                      {filteredModels.length === 0 ? (
                        <p className="px-2 py-6 text-center text-muted-foreground text-xs">
                          No model matches “{modelQuery.trim()}”
                        </p>
                      ) : (
                        filteredModels.map((m) => (
                          <button
                            key={m}
                            type="button"
                            className="w-full shrink-0 rounded-md px-2 py-1.5 text-left font-mono text-xs hover:bg-accent hover:text-accent-foreground"
                            onClick={() => {
                              setModel(m);
                              setModelsOpen(false);
                            }}
                          >
                            {m}
                          </button>
                        ))
                      )}
                    </div>
                  </PopoverContent>
                )}
              </Popover>
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="p-base-url">{tr("Base URL (optional)", "Base URL (선택)")}</Label>
            <Input
              id="p-base-url"
              className="font-mono"
              placeholder={
                format === "ollama"
                  ? OLLAMA_DOCKER_BASE_URL
                  : format === "openrouter"
                    ? OPENROUTER_DEFAULT_BASE_URL
                    : "https://api.openai.com/v1"
              }
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="p-api-key">
              {format === "ollama" ? tr("API Key (optional for Ollama)", "API Key (Ollama 선택 사항)") : "API Key"}
            </Label>
            <Input
              id="p-api-key"
              type="password"
              placeholder={keyPlaceholder}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              autoComplete="new-password"
              spellCheck={false}
              data-1p-ignore="true"
              data-lpignore="true"
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="p-cw">{tr("Context window (K)", "컨텍스트 크기 (K)")}</Label>
            <Input
              id="p-cw"
              type="number"
              min={0}
              max={1000}
              value={cw}
              onChange={(e) => setCw(e.target.value)}
              placeholder="200"
            />
            <p className="text-muted-foreground text-xs">
              {tr(
                "In thousand tokens (0 = default 200K, capped at 1000). Used to trigger conversation compression.",
                "천 토큰 단위(0 = 기본 200K, 최대 1000). 대화 압축 기준점으로 사용됩니다.",
              )}
            </p>
          </div>

          {/* Collapsible Advanced settings */}
          <div className="rounded-lg border">
            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              aria-expanded={advancedOpen}
              className="flex w-full items-center justify-between px-3 py-2.5 text-left font-medium text-sm transition-colors hover:bg-muted/50"
            >
              <span>{tr("Advanced settings", "고급 설정")}</span>
              {advancedOpen ? (
                <ChevronDownIcon className="size-4 text-muted-foreground" />
              ) : (
                <ChevronRightIcon className="size-4 text-muted-foreground" />
              )}
            </button>

            {advancedOpen && (
              <div className="grid gap-4 border-t p-3">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="p-rps">{tr("Rate limit per second", "초당 호출 제한 (RPS)")}</Label>
                    <Input id="p-rps" type="number" min={0} value={rps} onChange={(e) => setRps(e.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="p-rpm">{tr("Rate limit per minute", "분당 호출 제한 (RPM)")}</Label>
                    <Input id="p-rpm" type="number" min={0} value={rpm} onChange={(e) => setRpm(e.target.value)} />
                  </div>
                </div>

                <div className="grid gap-3 rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="grid gap-0.5">
                      <Label htmlFor="p-priority" className="text-sm">
                        {tr("Pool priority", "Pool 우선순위")}
                      </Label>
                      <p className="text-muted-foreground text-xs">
                        {tr("Higher numbers are tried first when Pool settings is On.", "Pool 설정이 On일 때 높은 숫자부터 우선 시도됩니다.")}
                      </p>
                    </div>
                    <Input
                      id="p-priority"
                      type="number"
                      className="w-24 shrink-0"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t pt-3">
                    <div className="grid gap-0.5">
                      <Label className="text-sm">{tr("Excluded from pool", "Pool 제외")}</Label>
                      <p className="text-muted-foreground text-xs">
                        {tr("Never use this profile as an automatic failover target.", "자동 장애 조치(Failover) 대상으로 사용하지 않습니다.")}
                      </p>
                    </div>
                    <Switch checked={poolExclude} onCheckedChange={setPoolExclude} aria-label="Excluded from pool" />
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t pt-3">
                    <div className="grid gap-0.5">
                      <Label className="text-sm">{tr("Streaming output", "스트리밍 출력")}</Label>
                      <p className="text-muted-foreground text-xs">
                        {tr("On (default) streams over SSE. Turn off only for gateways with broken SSE.", "켜짐(기본값) 시 SSE 스트리밍을 사용합니다.")}
                      </p>
                    </div>
                    <Switch checked={streaming} onCheckedChange={setStreaming} aria-label="Streaming output" />
                  </div>
                </div>

                <div className="grid gap-3 rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="grid gap-0.5">
                      <Label htmlFor="p-max-tokens" className="text-sm">
                        {tr("Output cap · max tokens", "최대 출력 토큰 (max_tokens)")}
                      </Label>
                      <p className="text-muted-foreground text-xs">
                        {tr("Max tokens per reply (0 = leave to provider default).", "응답당 최대 토큰 수 (0 = 제공자 기본값).")}
                      </p>
                    </div>
                    <Input
                      id="p-max-tokens"
                      type="number"
                      min={0}
                      className="w-28 shrink-0"
                      value={maxTokens}
                      onChange={(e) => setMaxTokens(e.target.value)}
                      placeholder="0"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t pt-3">
                    <div className="grid gap-0.5">
                      <Label className="text-sm">Cap field name</Label>
                      <p className="text-muted-foreground text-xs">{MAX_TOKENS_FIELD_HINTS[format]}</p>
                    </div>
                    <Select
                      value={format === "openai" ? maxTokensField : NONE}
                      onValueChange={setMaxTokensField}
                      disabled={format !== "openai"}
                    >
                      <SelectTrigger className="w-52 shrink-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MAX_TOKENS_FIELDS.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-3 rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="grid gap-0.5">
                      <Label className="text-sm">Thinking switch · thinking.type</Label>
                      <p className="text-muted-foreground text-xs">Controls whether the thinking field is sent.</p>
                    </div>
                    <Select value={thinkingType} onValueChange={setThinkingType}>
                      <SelectTrigger className="w-36 shrink-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {THINKING_TYPES.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t pt-3">
                    <div className="grid gap-0.5">
                      <Label className="text-sm">Thinking effort · reasoning_effort</Label>
                      <p className="text-muted-foreground text-xs">Optional effort level for reasoning models.</p>
                    </div>
                    <Select value={effort} onValueChange={setEffort}>
                      <SelectTrigger className="w-36 shrink-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {EFFORT_LEVELS.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="p-proxy">Proxy (optional)</Label>
                  <Input
                    id="p-proxy"
                    className="font-mono"
                    placeholder="socks5://user:pass@127.0.0.1:1080 · http://127.0.0.1:8080"
                    value={proxy}
                    onChange={(e) => setProxy(e.target.value)}
                  />
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="p-session-header">Custom session header (optional)</Label>
                  <Input
                    id="p-session-header"
                    className="font-mono"
                    placeholder="e.g. x-session-id (empty = not sent)"
                    value={sessionHeaderKey}
                    onChange={(e) => setSessionHeaderKey(e.target.value)}
                  />
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="p-user-agent">Custom User-Agent (optional)</Label>
                  <Input
                    id="p-user-agent"
                    className="font-mono"
                    placeholder="e.g. my-app/1.0 (empty = default UA)"
                    value={userAgent}
                    onChange={(e) => setUserAgent(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex gap-2 border-t px-4 py-3">
          <Button variant="outline" onClick={testConnection} disabled={testing}>
            {testing ? <Loader2Icon className="animate-spin" /> : <PlugZapIcon />}
            {testing ? tr("Testing…", "테스트 중…") : tr("Test connection", "연결 테스트")}
          </Button>
          <Button onClick={save} disabled={saving} className="flex-1">
            {saving && <Loader2Icon className="animate-spin" />}
            {!saving && (isNew ? <PlusIcon /> : <SaveIcon />)}
            {isNew ? tr("Create", "생성") : tr("Save", "저장")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

export default function LLMPage() {
  const tr = useTr();
  const ko = useLocale() === "ko";
  const [profiles, setProfiles] = React.useState<LLMProfile[]>([]);
  const [pool, setPool] = React.useState<LLMPoolStatus | null>(null);
  const [poolBusy, setPoolBusy] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<LLMProfile | null>(null);
  const [pendingDelete, setPendingDelete] = React.useState<LLMProfile | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const openEditor = React.useCallback((p: LLMProfile | null) => {
    setEditing(p);
    setEditOpen(true);
  }, []);

  const loadPool = React.useCallback(async () => {
    try {
      setPool(await api.llmPool());
    } catch {
      /* ignore */
    }
  }, []);

  const load = React.useCallback(async () => {
    try {
      setProfiles(await api.llmProfiles());
    } catch {
      /* ignore */
    }
    await loadPool();
  }, [loadPool]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const health = React.useMemo(() => {
    const m = new Map<string, LLMPoolMember>();
    for (const c of pool?.chain ?? []) m.set(c.profile_id, c);
    return m;
  }, [pool]);

  const poolOn = pool?.enabled ?? false;

  async function togglePool() {
    if (poolBusy) return;
    setPoolBusy(true);
    const next = !poolOn;
    try {
      // Keep llm_pool_bind_fallback at its default (false).
      await api.setSettings({ llm_pool_enabled: next, llm_pool_bind_fallback: false });
      await loadPool();
      toast.success(next ? "Pool settings: On" : "Pool settings: Off");
    } catch (e) {
      toast.error(`Failed to update pool settings: ${(e as Error).message}`);
    } finally {
      setPoolBusy(false);
    }
  }

  async function activate(id: string, name: string) {
    try {
      await api.activateLLMProfile(id);
      toast.success(`Activated: ${name}`);
      await load();
    } catch (e) {
      toast.error(`Activation failed: ${(e as Error).message}`);
    }
  }

  function requestRemove(p: LLMProfile) {
    if (p.is_default) {
      toast.error(tr("Cannot delete the active profile", "현재 활성화된 프로필은 삭제할 수 없습니다"));
      return;
    }
    setPendingDelete(p);
  }

  async function confirmRemove() {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await api.deleteLLMProfile(pendingDelete.id);
      toast.success(tr(`Deleted: ${pendingDelete.name}`, `삭제됨: ${pendingDelete.name}`));
      setPendingDelete(null);
      await load();
    } catch (e) {
      toast.error(`${tr("Delete failed: ", "삭제 실패: ")}${(e as Error).message}`);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="font-semibold text-xl tracking-tight">LLM</h1>
          <InfoHint
            side="right"
            text={tr(
              "Click a card to edit. The starred card is the active profile.",
              "카드를 클릭해 편집합니다. 별표가 표시된 카드가 활성 프로필입니다.",
            )}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={poolBusy}
            aria-pressed={poolOn}
            onClick={() => void togglePool()}
            className={cn(
              "transition-colors",
              !poolOn && "border-muted-foreground/25 bg-muted/70 text-muted-foreground hover:bg-muted",
            )}
          >
            {poolBusy ? (
              <Loader2Icon className="animate-spin" />
            ) : (
              <ZapIcon className={cn(!poolOn && "text-muted-foreground/70")} />
            )}
            {tr("Pool settings", "Pool 설정")}
            <Badge
              variant="outline"
              className={cn(
                "ml-1",
                poolOn
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "border-muted-foreground/30 bg-background/60 text-muted-foreground",
              )}
            >
              {poolOn ? "On" : "Off"}
            </Badge>
          </Button>
          <Button size="sm" variant="outline" onClick={() => openEditor(null)}>
            <PlusIcon /> {tr("Create", "추가")}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {profiles.map((p) => {
          const h = healthOf(p, health.get(p.id), ko);
          return (
            // biome-ignore lint/a11y/useSemanticElements: the card contains its own action buttons; a native <button> would nest buttons (invalid HTML)
            <Card
              key={p.id}
              role="button"
              tabIndex={0}
              onClick={() => openEditor(p)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openEditor(p);
                }
              }}
              className={cn(
                "cursor-pointer gap-0 py-4 outline-none transition-colors hover:border-foreground/30",
                p.is_default && "border-amber-400/50 bg-amber-400/5",
              )}
            >
              <CardContent className="grid gap-2 px-4">
                <div className="flex items-start gap-2">
                  <StarIcon
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      p.is_default ? "fill-amber-400 text-amber-400" : "text-muted-foreground",
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium text-sm">{p.name}</span>
                      <Badge variant="outline" className="uppercase">
                        {p.format}
                      </Badge>
                      <Badge variant="outline" className={cn("ml-auto", h.cls)} title={h.hint}>
                        {h.label}
                      </Badge>
                    </div>
                    <code className="mt-1 block truncate font-mono text-muted-foreground text-xs">{p.model}</code>
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-3 gap-y-0.5 pl-6 text-muted-foreground text-xs">
                  {p.api_key_hint && <span>{p.api_key_hint}</span>}
                  <span>
                    {p.rate_per_second}/s · {p.rate_per_minute}/min
                  </span>
                  {p.proxy && <span className="truncate">Proxy {p.proxy}</span>}
                  {p.reasoning_effort && (
                    <span>Thinking {p.reasoning_effort === "off" ? "off" : p.reasoning_effort}</span>
                  )}
                  {poolOn &&
                    !p.is_default &&
                    (p.pool_exclude ? <span>{tr("Excluded from pool", "Pool 제외")}</span> : <span>{tr("Priority", "우선순위")} {p.priority ?? 0}</span>)}
                </div>

                <div className="mt-1 flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    disabled={p.is_default}
                    onClick={(e) => {
                      e.stopPropagation();
                      void activate(p.id, p.name);
                    }}
                  >
                    {p.is_default ? tr("Active", "활성") : tr("Set as active", "활성으로 설정")}
                  </Button>
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label={tr("Delete profile", "프로필 삭제")}
                    onClick={(e) => {
                      e.stopPropagation();
                      requestRemove(p);
                    }}
                  >
                    <Trash2Icon className="text-destructive" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
        {profiles.length === 0 && (
          <div className="col-span-full rounded-lg border border-dashed p-10 text-center text-muted-foreground text-sm">
            {tr(
              'No model profiles yet — click "Create" in the top right to add the first one.',
              '등록된 모델 프로필이 없습니다. 우측 상단의 "추가" 버튼을 눌러 추가하세요.',
            )}
          </div>
        )}
      </div>

      <ProfileSheet profile={editing} open={editOpen} onOpenChange={setEditOpen} onSaved={() => void load()} />

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => { if (!o && !deleting) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr(`Delete LLM profile "${pendingDelete?.name}"?`, `LLM 프로필 "${pendingDelete?.name}"을(를) 삭제할까요?`)}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tr(
                `Model "${pendingDelete?.model}" configuration and saved credentials will be permanently removed. This action cannot be undone.`,
                `모델 "${pendingDelete?.model}" 설정과 저장된 인증 정보가 영구 삭제됩니다. 이 작업은 되돌릴 수 없습니다.`,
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
                void confirmRemove();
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

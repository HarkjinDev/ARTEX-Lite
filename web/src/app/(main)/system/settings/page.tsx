"use client";

import * as React from "react";

import { ChevronRightIcon, CpuIcon, FileTextIcon, GlobeIcon, KeyboardIcon, SearchIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api } from "@/lib/api";
import { CHAT_SEND_MODE_OPTIONS, type ChatSendMode, setChatSendMode, useChatSendMode } from "@/lib/chat-send-mode";
import { useT, useTr } from "@/lib/i18n";
import type { Settings } from "@/lib/types";

export default function SystemSettingsPage() {
  const t = useT();
  const tr = useTr();
  const [loaded, setLoaded] = React.useState(false);
  const [workers, setWorkers] = React.useState("3");
  const [savingWorkers, setSavingWorkers] = React.useState(false);
  const [reportLang, setReportLang] = React.useState<"en" | "ko">("en");
  const [savingReportLang, setSavingReportLang] = React.useState(false);

  // Advanced: Web search
  const [webSearch, setWebSearch] = React.useState(false);
  const [backend, setBackend] = React.useState("ddgs");
  const [braveKeySet, setBraveKeySet] = React.useState(false);
  const [braveKeyInput, setBraveKeyInput] = React.useState("");
  const [savingBraveKey, setSavingBraveKey] = React.useState(false);
  const [tavilyKeySet, setTavilyKeySet] = React.useState(false);
  const [tavilyKeyInput, setTavilyKeyInput] = React.useState("");
  const [savingTavilyKey, setSavingTavilyKey] = React.useState(false);
  const [keenableKeySet, setKeenableKeySet] = React.useState(false);
  const [keenableKeyInput, setKeenableKeyInput] = React.useState("");
  const [savingKeenableKey, setSavingKeenableKey] = React.useState(false);
  const [wsProxyInput, setWsProxyInput] = React.useState("");
  const [savingWsProxy, setSavingWsProxy] = React.useState(false);
  const [savingWebSearch, setSavingWebSearch] = React.useState(false);
  const [testingSearch, setTestingSearch] = React.useState(false);

  // Advanced: Global proxy
  const [globalProxyInput, setGlobalProxyInput] = React.useState("");
  const [savingGlobalProxy, setSavingGlobalProxy] = React.useState(false);

  const sendMode = useChatSendMode();

  const apply = React.useCallback((s: Settings) => {
    setWorkers(String(s.workers ?? 3));
    setReportLang(s.report_language === "ko" ? "ko" : "en");
    setWebSearch(!!s.web_search_enabled);
    setBackend(s.web_search_backend || "ddgs");
    setBraveKeySet(!!s.brave_key_set);
    setTavilyKeySet(!!s.tavily_key_set);
    setKeenableKeySet(!!s.keenable_key_set);
    setWsProxyInput(s.web_search_proxy ?? "");
    setGlobalProxyInput(s.global_proxy ?? "");
  }, []);

  React.useEffect(() => {
    api
      .settings()
      .then(apply)
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, [apply]);

  const saveReportLang = (next: "en" | "ko" | "") => {
    if (!next || next === reportLang) return;
    setSavingReportLang(true);
    api
      .setSettings({ report_language: next })
      .then((s) => {
        apply(s);
        toast.success(t("settings.reportLang.saved"));
      })
      .catch((e) => toast.error("Save failed: " + (e as Error).message))
      .finally(() => setSavingReportLang(false));
  };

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

  const saveWebSearch = (patch: Partial<Settings>) => {
    setSavingWebSearch(true);
    api
      .setSettings(patch)
      .then((s) => {
        apply(s);
        toast.success("Saved web search settings");
      })
      .catch((e) => {
        toast.error("Save failed: " + (e as Error).message);
        api
          .settings()
          .then(apply)
          .catch(() => undefined);
      })
      .finally(() => setSavingWebSearch(false));
  };

  const saveBraveKey = () => {
    setSavingBraveKey(true);
    api
      .setSettings({ brave_search_api_key: braveKeyInput })
      .then((s) => {
        apply(s);
        setBraveKeyInput("");
        toast.success("Saved Brave API Key");
      })
      .catch((e) => toast.error("Save failed: " + (e as Error).message))
      .finally(() => setSavingBraveKey(false));
  };

  const saveTavilyKey = () => {
    setSavingTavilyKey(true);
    api
      .setSettings({ tavily_search_api_key: tavilyKeyInput })
      .then((s) => {
        apply(s);
        setTavilyKeyInput("");
        toast.success("Saved Tavily API Key");
      })
      .catch((e) => toast.error("Save failed: " + (e as Error).message))
      .finally(() => setSavingTavilyKey(false));
  };

  const saveKeenableKey = () => {
    setSavingKeenableKey(true);
    api
      .setSettings({ keenable_search_api_key: keenableKeyInput })
      .then((s) => {
        apply(s);
        setKeenableKeyInput("");
        toast.success("Saved Keenable API Key");
      })
      .catch((e) => toast.error("Save failed: " + (e as Error).message))
      .finally(() => setSavingKeenableKey(false));
  };

  const saveWsProxy = () => {
    setSavingWsProxy(true);
    api
      .setSettings({ web_search_proxy: wsProxyInput.trim() })
      .then((s) => {
        apply(s);
        toast.success(wsProxyInput.trim() ? "Saved web search proxy" : "Cleared web search proxy (direct)");
      })
      .catch((e) => toast.error("Save failed: " + (e as Error).message))
      .finally(() => setSavingWsProxy(false));
  };

  const runSearchTest = () => {
    setTestingSearch(true);
    api
      .testWebSearch({
        web_search_backend: backend,
        web_search_proxy: wsProxyInput.trim(),
        brave_search_api_key: braveKeyInput,
        tavily_search_api_key: tavilyKeyInput,
        keenable_search_api_key: keenableKeyInput,
      })
      .then((r) => {
        if (r.ok) toast.success(`Search test succeeded · ${r.backend} returned ${r.count} results`);
        else toast.error("Search test failed: " + (r.error || "unknown error"));
      })
      .catch((e) => toast.error("Search test failed: " + (e as Error).message))
      .finally(() => setTestingSearch(false));
  };

  const saveGlobalProxy = () => {
    setSavingGlobalProxy(true);
    api
      .setSettings({ global_proxy: globalProxyInput.trim() })
      .then((s) => {
        apply(s);
        toast.success(globalProxyInput.trim() ? "Saved global proxy" : "Cleared global proxy (direct connection)");
      })
      .catch((e) => toast.error("Save failed: " + (e as Error).message))
      .finally(() => setSavingGlobalProxy(false));
  };

  return (
    <div className="flex flex-1 flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{tr("System Settings", "시스템 설정")}</h1>
        <p className="text-sm text-muted-foreground">
          {tr(
            "Runtime defaults for local execution. Scope and safety rules are configured in Guardrail Policy.",
            "로컬 실행의 기본 런타임 설정입니다. Scope 및 안전 규칙은 Guardrail 정책에서 관리합니다.",
          )}
        </p>
      </div>

      <div className="grid items-start gap-4 md:grid-cols-2 md:gap-5">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CpuIcon className="size-4 text-muted-foreground" />
              {tr("Worker Concurrency", "Worker 동시 실행 수")}
            </CardTitle>
            <CardDescription>
              {tr(
                "Maximum Worker agents running in parallel per task (default 3). Lower to 1–2 for local Ollama models.",
                "작업당 병렬 실행할 최대 Worker 수(기본값 3). 로컬 Ollama 모델 사용 시 1~2로 낮추는 것을 권장합니다.",
              )}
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
            <span className="text-xs text-muted-foreground">{tr("workers / task", "Worker / 작업")}</span>
            <Button size="sm" className="ml-auto" onClick={saveWorkers} disabled={!loaded || savingWorkers}>
              {tr("Save", "저장")}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyboardIcon className="size-4 text-muted-foreground" />
              {tr("Chat Send Shortcut", "채팅 전송 단축키")}
            </CardTitle>
            <CardDescription>
              {tr(
                "Keyboard shortcut for sending messages in Chat and Task consoles (saved locally in this browser).",
                "Chat 및 작업 콘솔에서 메시지를 전송할 단축키입니다(현재 브라우저에 저장됨).",
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <Label htmlFor="chat-send-mode" className="text-sm font-normal text-muted-foreground">
              {tr("Send mode", "전송 방식")}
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

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileTextIcon className="size-4 text-muted-foreground" />
              {t("settings.reportLang.title")}
            </CardTitle>
            <CardDescription>{t("settings.reportLang.desc")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <Label className="text-sm font-normal text-muted-foreground">{t("report.langLabel")}</Label>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={reportLang}
              disabled={!loaded || savingReportLang}
              onValueChange={(v) => saveReportLang(v as "en" | "ko" | "")}
            >
              <ToggleGroupItem value="en" className="px-4 text-xs">
                {t("report.langEn")}
              </ToggleGroupItem>
              <ToggleGroupItem value="ko" className="px-4 text-xs">
                {t("report.langKo")}
              </ToggleGroupItem>
            </ToggleGroup>
          </CardContent>
        </Card>
      </div>

      <Collapsible>
        <CollapsibleTrigger className="group flex w-full items-center gap-2 border-t pt-4 text-sm font-medium">
          <ChevronRightIcon className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
          {tr("Advanced settings", "고급 설정")}
          <span className="ml-auto text-xs font-normal text-muted-foreground">{tr("Web search · Global proxy", "웹 검색 · 전역 프록시")}</span>
        </CollapsibleTrigger>
        <CollapsibleContent className="grid items-start gap-4 pt-4 md:grid-cols-2 md:gap-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <SearchIcon className="size-4 text-muted-foreground" />
                {tr("Web Search", "웹 검색")}
              </CardTitle>
              <CardDescription>
                {tr(
                  "Master switch and search provider for the web_search tool. Off by default for offline environments; when enabled, individual agents can opt in under Agent settings.",
                  "web_search 도구의 전역 스위치와 검색 엔진 설정입니다. 오프라인 환경 기본값은 꺼짐이며, 활성화 후 각 Agent 설정에서 허용할 수 있습니다.",
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="web-search" className="text-sm font-normal text-muted-foreground">
                  {webSearch
                    ? tr("Enabled · available per agent", "활성화됨 · Agent별 허용 가능")
                    : tr("Off · agents cannot use web search", "꺼짐 · Agent 웹 검색 비활성화")}
                </Label>
                <Switch
                  id="web-search"
                  checked={webSearch}
                  disabled={!loaded || savingWebSearch}
                  onCheckedChange={(v) => {
                    setWebSearch(v);
                    saveWebSearch({ web_search_enabled: v });
                  }}
                />
              </div>

              {webSearch && (
                <>
                  <div className="flex items-center justify-between gap-4">
                    <Label htmlFor="web-search-source" className="text-sm font-normal text-muted-foreground">
                      Search source
                    </Label>
                    <Select
                      value={backend}
                      disabled={!loaded || savingWebSearch}
                      onValueChange={(v) => {
                        setBackend(v);
                        saveWebSearch({ web_search_backend: v });
                      }}
                    >
                      <SelectTrigger id="web-search-source" className="w-56 shrink-0">
                        <SelectValue placeholder="Choose a source" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ddgs">DuckDuckGo (free, no key)</SelectItem>
                        <SelectItem value="brave-free">Brave (requires key)</SelectItem>
                        <SelectItem value="tavily">Tavily (requires key)</SelectItem>
                        <SelectItem value="keenable">Keenable (optional key)</SelectItem>
                        <SelectItem value="deepseek">DeepSeek (official)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {backend === "brave-free" && (
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="brave-key" className="text-sm font-normal text-muted-foreground">
                        Brave Search API Key
                        {braveKeySet && <span className="ml-2 text-xs text-emerald-600 dark:text-emerald-400">Configured</span>}
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id="brave-key"
                          type="password"
                          autoComplete="off"
                          placeholder={braveKeySet ? "Configured (leave empty to keep)" : "Enter Brave API Key"}
                          value={braveKeyInput}
                          disabled={!loaded || savingBraveKey}
                          onChange={(e) => setBraveKeyInput(e.target.value)}
                        />
                        <Button
                          size="sm"
                          type="button"
                          onClick={saveBraveKey}
                          disabled={!loaded || savingBraveKey || braveKeyInput.trim() === ""}
                        >
                          Save
                        </Button>
                      </div>
                      {!braveKeySet && (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          Brave requires an API key before web search becomes active.
                        </p>
                      )}
                    </div>
                  )}

                  {backend === "tavily" && (
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="tavily-key" className="text-sm font-normal text-muted-foreground">
                        Tavily API Key
                        {tavilyKeySet && <span className="ml-2 text-xs text-emerald-600 dark:text-emerald-400">Configured</span>}
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id="tavily-key"
                          type="password"
                          autoComplete="off"
                          placeholder={tavilyKeySet ? "Configured (leave empty to keep)" : "Enter Tavily API Key (tvly-…)"}
                          value={tavilyKeyInput}
                          disabled={!loaded || savingTavilyKey}
                          onChange={(e) => setTavilyKeyInput(e.target.value)}
                        />
                        <Button
                          size="sm"
                          type="button"
                          onClick={saveTavilyKey}
                          disabled={!loaded || savingTavilyKey || tavilyKeyInput.trim() === ""}
                        >
                          Save
                        </Button>
                      </div>
                      {!tavilyKeySet && (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          Tavily requires an API key before web search becomes active.
                        </p>
                      )}
                    </div>
                  )}

                  {backend === "keenable" && (
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="keenable-key" className="text-sm font-normal text-muted-foreground">
                        Keenable API Key (optional)
                        {keenableKeySet && <span className="ml-2 text-xs text-emerald-600 dark:text-emerald-400">Configured</span>}
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id="keenable-key"
                          type="password"
                          autoComplete="off"
                          placeholder={keenableKeySet ? "Configured (leave empty to keep)" : "Leave empty for keyless endpoint"}
                          value={keenableKeyInput}
                          disabled={!loaded || savingKeenableKey}
                          onChange={(e) => setKeenableKeyInput(e.target.value)}
                        />
                        <Button
                          size="sm"
                          type="button"
                          onClick={saveKeenableKey}
                          disabled={!loaded || savingKeenableKey || keenableKeyInput.trim() === ""}
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  )}

                  {backend === "deepseek" && (
                    <p className="rounded-md border bg-muted/30 p-2.5 text-xs text-muted-foreground">
                      Reuses the active LLM config (official DeepSeek models via Anthropic protocol only).
                    </p>
                  )}

                  <div className="flex flex-col gap-2">
                    <Label htmlFor="ws-proxy" className="text-sm font-normal text-muted-foreground">
                      Search egress proxy (optional)
                    </Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="ws-proxy"
                        autoComplete="off"
                        placeholder="http://host:port or socks5://host:port (empty = direct)"
                        value={wsProxyInput}
                        disabled={!loaded || savingWsProxy}
                        onChange={(e) => setWsProxyInput(e.target.value)}
                      />
                      <Button size="sm" type="button" onClick={saveWsProxy} disabled={!loaded || savingWsProxy}>
                        Save
                      </Button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t pt-3">
                    <p className="text-xs text-muted-foreground">Verify the current search configuration with a test query.</p>
                    <Button
                      size="sm"
                      type="button"
                      variant="outline"
                      onClick={runSearchTest}
                      disabled={!loaded || testingSearch}
                      className="shrink-0"
                    >
                      {testingSearch ? "Testing…" : "Test search"}
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <GlobeIcon className="size-4 text-muted-foreground" />
                {tr("Global Proxy", "전역 프록시")}
              </CardTitle>
              <CardDescription>
                {tr(
                  "Route agent target traffic (Bash / WebFetch) through an egress proxy. Supports http, https, and socks5 (optional user:pass). Independent of LLM and web search proxies.",
                  "Agent 대상 트래픽(Bash / WebFetch)을 외부 프록시로 경유합니다. http, https, socks5를 지원하며 LLM·웹 검색 프록시와 독립적으로 동작합니다.",
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Label htmlFor="global-proxy" className="text-sm font-normal text-muted-foreground">
                {tr("Proxy address", "프록시 주소")}
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="global-proxy"
                  autoComplete="off"
                  placeholder="socks5://user:pass@host:1080 or http://host:port"
                  value={globalProxyInput}
                  disabled={!loaded || savingGlobalProxy}
                  onChange={(e) => setGlobalProxyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      saveGlobalProxy();
                    }
                  }}
                />
                <Button size="sm" type="button" onClick={saveGlobalProxy} disabled={!loaded || savingGlobalProxy}>
                  {tr("Save", "저장")}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {globalProxyInput.trim()
                  ? tr("Configured · agent target traffic uses this proxy", "설정됨 · 대상 트래픽이 이 프록시를 경유합니다")
                  : tr("Not configured · agent target traffic connects directly", "미설정 · 대상 트래픽이 직접 연결됩니다")}
              </p>
            </CardContent>
          </Card>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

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
import { useT } from "@/lib/i18n";
import type { Settings } from "@/lib/types";

export default function SystemSettingsPage() {
  const t = useT();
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
          Advanced settings
          <span className="ml-auto text-xs font-normal text-muted-foreground">Web search · Global proxy</span>
        </CollapsibleTrigger>
        <CollapsibleContent className="grid items-start gap-4 pt-4 md:grid-cols-2 md:gap-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <SearchIcon className="size-4 text-muted-foreground" />
                Web Search
              </CardTitle>
              <CardDescription>
                Master switch and search provider for the <code className="font-mono text-xs">web_search</code> tool.
                Off by default for offline environments; when enabled, individual agents can opt in under Agent settings.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="web-search" className="text-sm font-normal text-muted-foreground">
                  {webSearch ? "Enabled · available per agent" : "Off · agents cannot use web search"}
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
                Global Proxy
              </CardTitle>
              <CardDescription>
                Route agent target traffic (Bash / WebFetch) through an egress proxy. Supports{" "}
                <code className="font-mono text-xs">http</code>, <code className="font-mono text-xs">https</code>, and{" "}
                <code className="font-mono text-xs">socks5</code> (optional <code className="font-mono text-xs">user:pass</code>).
                Independent of LLM and web search proxies.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Label htmlFor="global-proxy" className="text-sm font-normal text-muted-foreground">
                Proxy address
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
                  Save
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {globalProxyInput.trim()
                  ? "Configured · agent target traffic uses this proxy"
                  : "Not configured · agent target traffic connects directly"}
              </p>
            </CardContent>
          </Card>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

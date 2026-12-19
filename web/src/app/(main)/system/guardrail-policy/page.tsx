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
import type { GuardrailPolicy, GuardrailPolicyResponse, MCPServer, Tool } from "@/lib/types";
import { cn } from "@/lib/utils";

type CoreToolDef = {
  key: string;
  label: string;
  description: string;
};

const CORE_RUNTIME_TOOLS: CoreToolDef[] = [
  { key: "Bash", label: "Bash", description: "Shell command execution" },
  { key: "shell_open", label: "shell_open", description: "Interactive shell session" },
  { key: "WebFetch", label: "WebFetch", description: "Direct HTTP/HTTPS fetch" },
  { key: "Write", label: "Write", description: "Create or overwrite files" },
  { key: "Edit", label: "Edit", description: "Modify existing files" },
  { key: "Read", label: "Read", description: "Read local files" },
];

const CORE_TOOL_KEYS_LOWER = new Set(CORE_RUNTIME_TOOLS.map((t) => t.key.toLowerCase()));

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
          Add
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
              Guardrail Policy
            </h1>
            {dirty && (
              <Badge variant="outline" className="border-amber-500/50 text-amber-600 dark:text-amber-400">
                Unsaved changes
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Manage global scope allowlists and block specific MCP servers or tools across all agents. Changes are recorded in Guardrail Audit.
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
                toast.info("Changes discarded");
              }
            }}
          >
            <RotateCcwIcon />
            Discard
          </Button>
          <Button size="sm" disabled={loading || saving} onClick={() => void save()}>
            {saving ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
            {saving ? "Saving…" : "Save policy"}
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
                Global Scope Allowlist
              </CardTitle>
              <CardDescription className="mt-1">
                Targets always permitted in addition to each task&apos;s own scope. When both are empty, outbound network targets are blocked.
              </CardDescription>
            </div>
            <Badge variant="outline" className="font-normal">
              {domains.length + cidrs.length} target(s) · {ports.length === 0 ? "All ports" : `${ports.length} port(s)`}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <ScopeTagSection
            id="gp-domains"
            label="Domains"
            placeholder="e.g. lab.local"
            emptyText="No domains configured"
            items={domains}
            onAdd={addDomains}
            onRemove={(item) => setDomains((prev) => prev.filter((x) => x !== item))}
          />
          <ScopeTagSection
            id="gp-cidrs"
            label="IP / CIDR"
            placeholder="e.g. 192.168.50.0/24"
            emptyText="No IPs or CIDRs configured"
            items={cidrs}
            onAdd={addCidrs}
            onRemove={(item) => setCidrs((prev) => prev.filter((x) => x !== item))}
          />
          <ScopeTagSection
            id="gp-ports"
            label="Ports"
            placeholder="e.g. 80, 443"
            emptyText="All ports allowed when empty"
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
                MCP Guardrail
              </CardTitle>
              <CardDescription className="mt-1">
                Globally block MCP servers across all agents, overriding individual agent bindings.
              </CardDescription>
            </div>
            <Badge
              variant={blockedMcpCount > 0 ? "destructive" : "outline"}
              className="font-normal"
            >
              {blockedMcpCount} blocked
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {mcpServers.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No MCP servers registered yet.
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
                            Blocked
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {s.tools && s.tools.length > 0 ? `${s.tools.length} tools` : "No tools discovered"}
                        {!s.enabled ? " · Disabled in MCP" : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Label htmlFor={`mcp-block-${s.id}`} className="text-xs text-muted-foreground">
                        Block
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
              <span className="text-xs text-muted-foreground">Unregistered blocked entries:</span>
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
                Tools Guardrail
              </CardTitle>
              <CardDescription className="mt-1">
                Globally block core runtime tools or registered system/custom tools across all agents.
              </CardDescription>
            </div>
            <Badge
              variant={blockedTools.length > 0 ? "destructive" : "outline"}
              className="font-normal"
            >
              {blockedTools.length} blocked
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {blockedTools.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
              <span className="mr-1 text-xs font-medium text-destructive">Blocked tools:</span>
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
              <h3 className="text-sm font-medium">Core runtime tools</h3>
              <p className="text-xs text-muted-foreground">
                Built-in execution primitives available to agents at runtime.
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
                            Blocked
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{t.description}</p>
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
                <h3 className="text-sm font-medium">Registered tools</h3>
                <p className="text-xs text-muted-foreground">
                  System and custom tools ({filteredTools.length} / {nonCoreRegisteredTools.length} shown).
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
                  Blocked only
                </Button>
                <div className="relative w-60">
                  <SearchIcon className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="h-8 pl-8 text-xs"
                    placeholder="Search tools…"
                    value={toolQuery}
                    onChange={(e) => setToolQuery(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {filteredTools.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                No tools match the current filter.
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
            <span className="text-sm font-medium">Immutable Safety Defaults</span>
            <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
              {hardBoundaries.length} hard rules · {disabledModules.length} offline blocks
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
                <h3 className="text-sm font-medium">Hard Rules</h3>
                <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
                  {hardBoundaries.length}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  Enforced before every tool or MCP call and cannot be disabled.
                </span>
              </div>
              <div className="flex flex-col gap-2.5">
                {hardBoundaries.map((b) => (
                  <div key={b.id} className="space-y-1.5 rounded-lg border bg-muted/20 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">{b.title}</p>
                      <Badge variant="secondary" className="text-[10px] font-normal">
                        Always on
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{b.description}</p>
                    {b.items && b.items.length > 0 && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                        {b.items.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {disabledModules.length > 0 && (
              <>
                <Separator />

                {/* Offline Blocks */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <WifiOffIcon className="size-4 text-muted-foreground" />
                    <h3 className="text-sm font-medium">Offline Blocks</h3>
                    <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
                      {disabledModules.length}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      External network modules permanently disabled in the backend.
                    </span>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {disabledModules.map((m) => (
                      <div key={m.id} className="space-y-1 rounded-lg border border-dashed bg-muted/15 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium">{m.title}</p>
                          <Badge variant="outline" className="text-[10px] font-normal text-muted-foreground">
                            Disabled
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">{m.description}</p>
                      </div>
                    ))}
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

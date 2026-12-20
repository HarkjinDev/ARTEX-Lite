import {
  Activity,
  Bot,
  Brain,
  Bug,
  ClipboardList,
  LayoutDashboard,
  type LucideIcon,
  MessageSquare,
  Plug,
  ScrollText,
  Settings2,
  ShieldAlert,
  Sparkles,
  Target,
  Wrench,
} from "lucide-react";

import type { TranslationKey } from "@/lib/i18n/en";

export type NavBadge = "new" | "soon";

export interface NavSubItem {
  id: string;
  title: string;
  url: string;
  icon?: LucideIcon;
  badge?: NavBadge;
  disabled?: boolean;
  newTab?: boolean;
}

interface NavItemBase {
  id: string;
  title: string;
  titleKey?: TranslationKey;
  icon?: LucideIcon;
  badge?: NavBadge;
  disabled?: boolean;
  newTab?: boolean;
}

export interface NavMainLinkItem extends NavItemBase {
  url: string;
  subItems?: never;
}

export interface NavMainParentItem extends NavItemBase {
  subItems: NavSubItem[];
}

export type NavMainItem = NavMainLinkItem | NavMainParentItem;

export interface NavGroup {
  id: number;
  label?: string;
  labelKey?: TranslationKey;
  items: NavMainItem[];
}

// ARTEX Lite v2 navigation (Core 4 + Configuration 5 + Observability 2 + Safety & System 3).
export const sidebarItems: NavGroup[] = [
  {
    id: 1,
    label: "Core",
    labelKey: "nav.group.core",
    items: [
      { id: "dashboard", title: "Dashboard", titleKey: "nav.item.dashboard", url: "/dashboard", icon: LayoutDashboard },
      { id: "chat", title: "Chat", titleKey: "nav.item.chat", url: "/chat", icon: MessageSquare },
      { id: "tasks", title: "Tasks", titleKey: "nav.item.tasks", url: "/function/tasks", icon: Target },
      { id: "findings", title: "Findings", titleKey: "nav.item.findings", url: "/function/findings", icon: Bug },
    ],
  },
  {
    id: 2,
    label: "Configuration",
    labelKey: "nav.group.configuration",
    items: [
      { id: "llm", title: "LLM", titleKey: "nav.item.llm", url: "/system/llm", icon: Brain },
      { id: "agents", title: "Agent", titleKey: "nav.item.agents", url: "/system/agents", icon: Bot },
      { id: "skills", title: "Skill", titleKey: "nav.item.skills", url: "/system/skills", icon: Sparkles },
      { id: "mcp", title: "MCP", titleKey: "nav.item.mcp", url: "/system/mcp", icon: Plug },
      { id: "tools", title: "Tools", titleKey: "nav.item.tools", url: "/system/tools", icon: Wrench },
    ],
  },
  {
    id: 3,
    label: "Observability",
    labelKey: "nav.group.observability",
    items: [
      { id: "observability", title: "Observability", titleKey: "nav.item.observability", url: "/system/observability", icon: Activity },
      { id: "logs", title: "System Logs", titleKey: "nav.item.logs", url: "/system/logs", icon: ScrollText },
    ],
  },
  {
    id: 4,
    label: "Safety & System",
    labelKey: "nav.group.safetySystem",
    items: [
      { id: "guardrail-policy", title: "Guardrail Policy", titleKey: "nav.item.guardrail-policy", url: "/system/guardrail-policy", icon: ShieldAlert },
      { id: "guardrail-audit", title: "Guardrail Audit", titleKey: "nav.item.guardrail-audit", url: "/system/guardrail-audit", icon: ClipboardList },
      { id: "settings", title: "System Settings", titleKey: "nav.item.settings", url: "/system/settings", icon: Settings2 },
    ],
  },
];

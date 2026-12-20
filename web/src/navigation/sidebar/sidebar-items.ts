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
  items: NavMainItem[];
}

// ARTEX Lite v2 navigation (Core 4 + Configuration 5 + Observability 2 + Safety & System 3).
export const sidebarItems: NavGroup[] = [
  {
    id: 1,
    label: "Core",
    items: [
      { id: "dashboard", title: "Dashboard", url: "/dashboard", icon: LayoutDashboard },
      { id: "chat", title: "Chat", url: "/chat", icon: MessageSquare },
      { id: "tasks", title: "Tasks", url: "/function/tasks", icon: Target },
      { id: "findings", title: "Findings", url: "/function/findings", icon: Bug },
    ],
  },
  {
    id: 2,
    label: "Configuration",
    items: [
      { id: "llm", title: "LLM", url: "/system/llm", icon: Brain },
      { id: "agents", title: "Agent", url: "/system/agents", icon: Bot },
      { id: "skills", title: "Skill", url: "/system/skills", icon: Sparkles },
      { id: "mcp", title: "MCP", url: "/system/mcp", icon: Plug },
      { id: "tools", title: "Tools", url: "/system/tools", icon: Wrench },
    ],
  },
  {
    id: 3,
    label: "Observability",
    items: [
      { id: "observability", title: "Observability", url: "/system/observability", icon: Activity },
      { id: "logs", title: "System Logs", url: "/system/logs", icon: ScrollText },
    ],
  },
  {
    id: 4,
    label: "Safety & System",
    items: [
      { id: "guardrail-policy", title: "Guardrail Policy", url: "/system/guardrail-policy", icon: ShieldAlert },
      { id: "guardrail-audit", title: "Guardrail Audit", url: "/system/guardrail-audit", icon: ClipboardList },
      { id: "settings", title: "System Settings", url: "/system/settings", icon: Settings2 },
    ],
  },
];

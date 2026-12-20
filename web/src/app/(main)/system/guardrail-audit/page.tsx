"use client";

import { ClipboardListIcon } from "lucide-react";

import { GuardrailAuditTable } from "@/components/guardrail-audit-table";
import { useTr } from "@/lib/i18n";

export default function GuardrailAuditPage() {
  const tr = useTr();
  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <ClipboardListIcon className="size-5" />
          {tr("Guardrail Audit", "Guardrail 감사")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {tr(
            "Audit ledger of all tool, MCP, skill, scope, budget, and policy events recorded by the guardrail harness.",
            "Guardrail 하네스가 기록한 모든 도구, MCP, Skill, Scope, 예산 및 정책 이벤트 감사 이력",
          )}
        </p>
      </div>
      <GuardrailAuditTable />
    </div>
  );
}

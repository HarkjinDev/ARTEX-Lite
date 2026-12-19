"use client";

import { ClipboardListIcon } from "lucide-react";

import { GuardrailAuditTable } from "@/components/guardrail-audit-table";

export default function GuardrailAuditPage() {
  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <ClipboardListIcon className="size-5" />
          Guardrail Audit
        </h1>
        <p className="text-sm text-muted-foreground">
          Audit ledger of all tool, MCP, skill, scope, budget, and policy events recorded by the guardrail harness.
        </p>
      </div>
      <GuardrailAuditTable />
    </div>
  );
}

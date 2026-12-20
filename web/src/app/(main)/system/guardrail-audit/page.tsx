"use client";

import { ClipboardListIcon } from "lucide-react";

import { GuardrailAuditTable } from "@/components/guardrail-audit-table";
import { useTr } from "@/lib/i18n";

export default function GuardrailAuditPage() {
  const tr = useTr();
  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-6">
      <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
        <ClipboardListIcon className="size-5" />
        {tr("Guardrail Audit", "Guardrail 감사")}
      </h1>
      <GuardrailAuditTable />
    </div>
  );
}

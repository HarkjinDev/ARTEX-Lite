"use client";

import Link from "next/link";
import { ClipboardListIcon } from "lucide-react";

import { GuardrailAuditTable } from "@/components/guardrail-audit-table";
import { Button } from "@/components/ui/button";

export default function GuardrailAuditPage() {
  return (
    <div className="flex flex-1 flex-col gap-4 md:gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <ClipboardListIcon className="size-5" />
            Guardrail Audit
          </h1>
          <p className="text-sm text-muted-foreground">
            에이전트 하네스가 기록한 모든 도구·스킬·MCP·범위·예산·정책 변경 감사 원장입니다.
          </p>
        </div>
        <Button size="sm" variant="outline" asChild>
          <Link href="/system/guardrail-policy">Guardrail Policy 설정</Link>
        </Button>
      </div>
      <GuardrailAuditTable />
    </div>
  );
}

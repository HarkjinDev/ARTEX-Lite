"use client";

import * as React from "react";

import { CheckIcon, CopyIcon, DownloadIcon, FileTextIcon } from "lucide-react";
import { toast } from "sonner";

import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { copyText } from "@/lib/utils";

export function ReportTab({ taskId }: { taskId: string }) {
  const t = useT();
  const [reportLang, setReportLang] = React.useState<"en" | "ko" | null>(null);
  const [report, setReport] = React.useState<string>("");
  const [loading, setLoading] = React.useState(true);
  const [copied, setCopied] = React.useState(false);

  // Initialize from saved System Settings report_language (defaults to "en").
  React.useEffect(() => {
    let active = true;
    api
      .settings()
      .then((s) => {
        if (active) setReportLang(s.report_language === "ko" ? "ko" : "en");
      })
      .catch(() => {
        if (active) setReportLang("en");
      });
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    if (!reportLang) return;
    let active = true;
    setLoading(true);
    api
      .report(taskId, reportLang)
      .then((text) => {
        if (active) setReport(text);
      })
      .catch(() => {
        if (active) setReport("");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [taskId, reportLang]);

  async function copy() {
    if (!report) return;
    const ok = await copyText(report);
    if (ok) {
      setCopied(true);
      toast.success(t("report.copied"));
      setTimeout(() => setCopied(false), 1500);
    } else {
      toast.error(t("report.copyFailed"));
    }
  }

  function download() {
    if (!report) return;
    const suffix = reportLang === "ko" ? "-ko" : "";
    const filename = `artex-task-${taskId}-report${suffix}.md`;
    const blob = new Blob([report], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(t("report.downloaded", { filename }));
  }

  let content: React.ReactNode;
  if (loading) {
    content = (
      <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed py-16 text-muted-foreground text-sm">
        <FileTextIcon className="size-8 opacity-40" />
        {t("report.loading")}
      </div>
    );
  } else if (report) {
    content = (
      <div className="max-h-[60vh] overflow-auto rounded-md border bg-muted/20 p-4">
        <Markdown text={report} />
      </div>
    );
  } else {
    content = (
      <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed py-16 text-muted-foreground text-sm">
        <FileTextIcon className="size-8 opacity-40" />
        {t("report.empty")}
      </div>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <FileTextIcon className="size-4" /> {t("report.title")}
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            value={reportLang ?? "en"}
            onValueChange={(v) => {
              if (v === "en" || v === "ko") setReportLang(v);
            }}
            aria-label={t("report.langLabel")}
          >
            <ToggleGroupItem value="en" className="h-8 px-2.5 text-xs">
              {t("report.langEn")}
            </ToggleGroupItem>
            <ToggleGroupItem value="ko" className="h-8 px-2.5 text-xs">
              {t("report.langKo")}
            </ToggleGroupItem>
          </ToggleGroup>
          {report && (
            <>
              <Button size="sm" variant="outline" onClick={copy}>
                {copied ? <CheckIcon /> : <CopyIcon />} {t("report.copy")}
              </Button>
              <Button size="sm" variant="outline" onClick={download}>
                <DownloadIcon /> {t("report.download")}
              </Button>
            </>
          )}
        </div>
      </CardHeader>
      <CardContent>{content}</CardContent>
    </Card>
  );
}

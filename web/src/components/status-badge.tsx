"use client";

import { type TranslationKey, useT } from "@/lib/i18n";
import {
  statusMeta,
  toneClasses,
  toneDot,
  type StatusDomain,
  type Tone,
} from "@/lib/status";
import { cn } from "@/lib/utils";

export function useStatusLabel() {
  const t = useT();
  return (domain: StatusDomain, value: string): string => {
    const meta = statusMeta(domain, value);
    const key = `status.${domain}.${value}` as TranslationKey;
    const translated = t(key);
    return translated === key ? meta.label : translated;
  };
}

export function StatusBadge({
  domain,
  value,
  dot = false,
  className,
}: {
  domain: StatusDomain;
  value: string;
  dot?: boolean;
  className?: string;
}) {
  const statusLabel = useStatusLabel();
  const meta = statusMeta(domain, value);
  const label = statusLabel(domain, value);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        toneClasses[meta.tone],
        className,
      )}
    >
      {dot && (
        <span className={cn("size-1.5 rounded-full", toneDot[meta.tone])} />
      )}
      {label}
    </span>
  );
}

export function ToneDot({ tone }: { tone: Tone }) {
  return <span className={cn("size-2 rounded-full", toneDot[tone])} />;
}

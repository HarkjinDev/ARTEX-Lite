"use client";

import * as React from "react";

import { CheckIcon, CopyIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useTr } from "@/lib/i18n";
import { cn, copyText } from "@/lib/utils";

type CopyButtonProps = {
  // text to copy; empty disables the button.
  text: string | null | undefined;
  // toast message shown after a successful copy, defaults to "Copied".
  successMessage?: string;
  label?: React.ReactNode;
  size?: React.ComponentProps<typeof Button>["size"];
  variant?: React.ComponentProps<typeof Button>["variant"];
  className?: string;
};

// CopyButton is the shared "copy to clipboard" button: built-in success/failure feedback, and in non-secure HTTP
// contexts it degrades automatically (see copyText).
export function CopyButton({
  text,
  successMessage,
  label,
  size = "sm",
  variant = "outline",
  className,
}: CopyButtonProps) {
  const tr = useTr();
  const effectiveLabel = label ?? tr("Copy", "복사");
  const effectiveSuccess = successMessage ?? tr("Copied", "복사되었습니다");
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function handleCopy() {
    if (!text) return;
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      toast.success(effectiveSuccess);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } else {
      toast.error(tr("Copy failed; select the text manually to copy", "복사에 실패했습니다. 텍스트를 직접 선택해 복사하세요"));
    }
  }

  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      className={cn(className)}
      disabled={!text}
      onClick={handleCopy}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
      {effectiveLabel}
    </Button>
  );
}

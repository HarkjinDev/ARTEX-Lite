"use client";

import { CircleAlertIcon } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

// InfoHint is a compact circular "!" icon that reveals an explanation on hover or
// keyboard focus. Use it instead of a subtitle paragraph: only essential notes
// survive, and they stay out of the way until the user asks for them.
// Never nest it inside another <button> (e.g. a CollapsibleTrigger).
export function InfoHint({
  text,
  side = "top",
  className,
  label,
}: {
  text: string;
  side?: "top" | "right" | "bottom" | "left";
  className?: string;
  label?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label ?? text}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "inline-flex shrink-0 cursor-help items-center justify-center rounded-full text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          <CircleAlertIcon className="size-3.5" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side={side} className="max-w-xs text-xs leading-relaxed font-normal">
        {text}
      </TooltipContent>
    </Tooltip>
  );
}

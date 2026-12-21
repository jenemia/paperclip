import { Languages } from "lucide-react";

import { cn } from "@/lib/utils";
import { getUiLocale, setUiLocale } from "../i18n/ko-overlay";

interface LanguageToggleProps {
  className?: string;
  variant?: "menu-action" | "compact-menu-action";
  onAfterToggle?: () => void;
}

/**
 * Fork feature: Korean/English UI toggle. The Korean overlay translates
 * rendered text in place, so switching language reloads the page.
 * Labels carry data-no-translate so they always show both language names.
 */
export function LanguageToggle({
  className,
  variant = "compact-menu-action",
  onAfterToggle,
}: LanguageToggleProps) {
  const locale = getUiLocale();
  const label = locale === "ko" ? "English로 전환" : "한국어로 전환";

  function handleClick() {
    onAfterToggle?.();
    setUiLocale(locale === "ko" ? "en" : "ko");
  }

  if (variant === "menu-action") {
    return (
      <button
        type="button"
        data-no-translate
        className={cn(
          "flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-accent",
          className,
        )}
        onClick={handleClick}
      >
        <span className="mt-0.5 rounded-lg border border-border bg-background/70 p-2 text-muted-foreground">
          <Languages className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-foreground">{label}</span>
          <span className="block text-xs text-muted-foreground">
            {locale === "ko" ? "UI 언어를 영어로 바꿉니다." : "UI 언어를 한국어로 바꿉니다."}
          </span>
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-no-translate
      className={cn(
        "flex h-(--profile-popover-row-height) w-full items-center gap-(--profile-popover-row-gap) rounded-lg px-2.5 text-left text-(length:--text-compact) font-medium leading-(--profile-popover-label-line-height) text-foreground transition-colors hover:bg-accent",
        className,
      )}
      onClick={handleClick}
    >
      <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
        <Languages className="size-4" />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

import type { AccentColor, AppSettings } from "@/types/svn";

export const ACCENT_PALETTE: Record<
  AccentColor,
  { light: string; dark: string; selLight: string; selDark: string }
> = {
  blue: {
    light: "#2563eb",
    dark: "#3b82f6",
    selLight: "rgba(37, 99, 235, 0.12)",
    selDark: "rgba(59, 130, 246, 0.2)",
  },
  amber: {
    light: "#d97706",
    dark: "#f59e0b",
    selLight: "rgba(217, 119, 6, 0.13)",
    selDark: "rgba(245, 158, 11, 0.2)",
  },
  emerald: {
    light: "#059669",
    dark: "#10b981",
    selLight: "rgba(5, 150, 105, 0.12)",
    selDark: "rgba(16, 185, 129, 0.2)",
  },
  violet: {
    light: "#7c3aed",
    dark: "#8b5cf6",
    selLight: "rgba(124, 58, 237, 0.12)",
    selDark: "rgba(139, 92, 246, 0.2)",
  },
  rose: {
    light: "#e11d48",
    dark: "#f43f5e",
    selLight: "rgba(225, 29, 72, 0.12)",
    selDark: "rgba(244, 63, 94, 0.2)",
  },
  slate: {
    light: "#475569",
    dark: "#94a3b8",
    selLight: "rgba(71, 85, 105, 0.12)",
    selDark: "rgba(148, 163, 184, 0.2)",
  },
};

export function resolveAppIconVariant(
  settings: Pick<AppSettings, "iconStyle">,
  dark: boolean
): "light" | "dark" {
  const style = settings.iconStyle || "auto";
  if (style === "light" || style === "dark") return style;
  return dark ? "dark" : "light";
}

export function resolveRootFontPx(uiFontSize?: number): number {
  const uiSize = uiFontSize || 14;
  return uiSize <= 13 ? 15 : uiSize >= 15 ? 18 : 16.5;
}

export function applyAppearanceCssVars(
  settings: Pick<AppSettings, "accentColor" | "uiFontSize" | "fontSize" | "codeLineHeight">,
  dark: boolean,
  target: CSSStyleDeclaration = document.documentElement.style
) {
  const accent = ACCENT_PALETTE[settings.accentColor || "blue"] ?? ACCENT_PALETTE.blue;
  target.setProperty("--accent", dark ? accent.dark : accent.light);
  target.setProperty("--bg-selected", dark ? accent.selDark : accent.selLight);
  target.setProperty("--ui-root-size", `${resolveRootFontPx(settings.uiFontSize)}px`);
  target.setProperty("--code-font-size", `${settings.fontSize || 12}px`);
  target.setProperty("--code-line-height", String(settings.codeLineHeight || 1.55));
}

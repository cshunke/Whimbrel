import type { AccentColor, AppSettings } from "@/types/svn";

export const ACCENT_PALETTE: Record<
  AccentColor,
  {
    light: string;
    dark: string;
    selLight: string;
    selDark: string;
    borderLight: string;
    borderDark: string;
  }
> = {
  blue: {
    light: "#2563eb",
    dark: "#4f8df9",
    selLight: "rgba(37, 99, 235, 0.11)",
    selDark: "rgba(79, 141, 249, 0.20)",
    borderLight: "rgba(37, 99, 235, 0.34)",
    borderDark: "rgba(79, 141, 249, 0.40)",
  },
  amber: {
    light: "#c8710a",
    dark: "#f59e0b",
    selLight: "rgba(200, 113, 10, 0.12)",
    selDark: "rgba(245, 158, 11, 0.20)",
    borderLight: "rgba(200, 113, 10, 0.34)",
    borderDark: "rgba(245, 158, 11, 0.40)",
  },
  emerald: {
    light: "#059669",
    dark: "#10b981",
    selLight: "rgba(5, 150, 105, 0.11)",
    selDark: "rgba(16, 185, 129, 0.20)",
    borderLight: "rgba(5, 150, 105, 0.34)",
    borderDark: "rgba(16, 185, 129, 0.40)",
  },
  violet: {
    light: "#6d28d9",
    dark: "#8b7cf6",
    selLight: "rgba(109, 40, 217, 0.11)",
    selDark: "rgba(139, 124, 246, 0.21)",
    borderLight: "rgba(109, 40, 217, 0.34)",
    borderDark: "rgba(139, 124, 246, 0.42)",
  },
  rose: {
    light: "#d92652",
    dark: "#fb567c",
    selLight: "rgba(217, 38, 82, 0.11)",
    selDark: "rgba(251, 86, 124, 0.20)",
    borderLight: "rgba(217, 38, 82, 0.34)",
    borderDark: "rgba(251, 86, 124, 0.40)",
  },
  slate: {
    light: "#475569",
    dark: "#94a3b8",
    selLight: "rgba(71, 85, 105, 0.12)",
    selDark: "rgba(148, 163, 184, 0.20)",
    borderLight: "rgba(71, 85, 105, 0.32)",
    borderDark: "rgba(148, 163, 184, 0.38)",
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
  target.setProperty("--border-accent", dark ? accent.borderDark : accent.borderLight);
  target.setProperty("--ui-root-size", `${resolveRootFontPx(settings.uiFontSize)}px`);
  target.setProperty("--code-font-size", `${settings.fontSize || 12}px`);
  target.setProperty("--code-line-height", String(settings.codeLineHeight || 1.55));
}

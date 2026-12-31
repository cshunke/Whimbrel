export interface PlatformNavigator {
  platform?: string;
  userAgent?: string;
}

function currentNavigator(): PlatformNavigator | null {
  return typeof navigator === "undefined" ? null : navigator;
}

export function isMacPlatform(nav: PlatformNavigator | null = currentNavigator()): boolean {
  if (!nav) return false;
  return /Mac|iPhone|iPad|iPod/i.test(nav.platform || nav.userAgent || "");
}

export function modifierSymbols(nav?: PlatformNavigator | null): { mod: string; shift: string; modShift: string } {
  const mac = isMacPlatform(nav);
  return {
    mod: mac ? "⌘" : "Ctrl",
    shift: mac ? "⇧" : "Shift",
    modShift: mac ? "⌘⇧" : "Ctrl+Shift+",
  };
}

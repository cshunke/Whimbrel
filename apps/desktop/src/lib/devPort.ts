export const DEFAULT_DEV_PORT = 1420;

/** Parse WHIMBREL_DEV_PORT; blank/unset means the default Tauri/Vite port. */
export function parseDevPort(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return DEFAULT_DEV_PORT;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const port = Number(trimmed);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

export interface TauriDevConfig {
  build?: { devUrl?: string };
  app?: { security?: { devCsp?: string } };
}

/**
 * Tauri CLI `--config` override for a non-default dev port: move devUrl and
 * rewrite the HMR origins inside devCsp so the webview can connect to Vite.
 */
export function tauriDevOverrides(
  config: TauriDevConfig,
  port: number
): Record<string, unknown> | null {
  if (port === DEFAULT_DEV_PORT) return null;
  const devUrl = `http://localhost:${port}`;
  const baseDevCsp = config.app?.security?.devCsp?.trim() ?? "";
  const security = baseDevCsp
    ? { devCsp: baseDevCsp.replaceAll("localhost:1420", `localhost:${port}`) }
    : {};
  return { build: { devUrl }, app: { security } };
}

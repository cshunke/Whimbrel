import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseDevPort, tauriDevOverrides } from "../apps/desktop/src/lib/devPort";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rawPort = process.env.WHIMBREL_DEV_PORT;
const port = parseDevPort(rawPort);
if (port === null) {
  console.error(
    `Invalid WHIMBREL_DEV_PORT=${rawPort ?? ""}: expected an integer between 1 and 65535`
  );
  process.exit(1);
}

const args = ["run", "tauri", "dev"];
if (port !== 1420) {
  const configPath = path.join(root, "src-tauri", "tauri.conf.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const override = tauriDevOverrides(config, port);
  if (override) args.push("--config", JSON.stringify(override));
}

const child = spawn(process.execPath, args, {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, WHIMBREL_DEV_PORT: String(port) },
});
child.on("error", (err) => {
  console.error(err.message);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});

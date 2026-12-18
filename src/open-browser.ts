import { spawn } from "node:child_process";

// Opens the page in the default browser, in a new tab. Best effort: where there is no browser (a server,
// a container) or it fails to start, the URL printed in the terminal is enough. MIKROBO_NO_OPEN=1 turns it off.
export function openBrowser(url: string, platform: NodeJS.Platform = process.platform): void {
  if (process.env.MIKROBO_NO_OPEN) return;
  const [cmd, args]: [string, string[]] =
    platform === "darwin" ? ["open", [url]]
    : platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, args, { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
  } catch {
    // ignored: see above
  }
}

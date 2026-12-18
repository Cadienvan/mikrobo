// A path as people read it: the home folder becomes "~".
export function tildePath(full: string, home: string): string {
  const base = home.replace(/\/+$/, "");
  if (!base || !full) return full;
  if (full === base) return "~";
  return full.startsWith(`${base}/`) ? `~${full.slice(base.length)}` : full;
}

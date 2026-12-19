import type { ErrorKind } from "@/components/ErrorScreen";

/**
 * Picks which screen to show for a thrown error. No internet is the visitor's
 * side; a failed fetch or script load while online means our servers can't be
 * reached; anything else is a bug on our side.
 */
export function classifyError(error: unknown): ErrorKind {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  const e = error as { name?: string; message?: string } | null;
  const text = `${e?.name ?? ""} ${e?.message ?? ""}`;
  if (/ChunkLoadError|Loading chunk|Failed to fetch|Load failed|NetworkError|fetch failed|Failed to load/i.test(text)) return "down";
  return "server";
}

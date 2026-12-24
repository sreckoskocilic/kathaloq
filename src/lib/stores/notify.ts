import { writable } from "svelte/store";

export interface Notice {
  id: number;
  message: string;
}

let nextId = 0;

const MAX_NOTICES = 5;

export const notices = writable<Notice[]>([]);

export function notify(message: string): void {
  const id = ++nextId;
  notices.update((all) => [...all, { id, message }].slice(-MAX_NOTICES));
}

export function notifyError(context: string, error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  notify(detail && detail !== "undefined" ? `${context}: ${detail}` : context);
}

export function skippedMessage(skipped: string[]): string {
  const shown = skipped.slice(0, 3).join(", ");
  const more = skipped.length > 3 ? ` and ${skipped.length - 3} more` : "";
  const what = skipped.length === 1 ? "1 item" : `${skipped.length} items`;
  return `Catalog added, but ${what} could not be read and ${skipped.length === 1 ? "was" : "were"} skipped: ${shown}${more}. Syncing this catalog will fail until they are readable.`;
}

export function withoutDetailsMessage(count: number): string {
  const what = count === 1 ? "1 media file has" : `${count} media files have`;
  return `${what} no details because ffprobe is missing or not working. Install or repair FFmpeg (brew install ffmpeg), then sync this catalog to fill them in.`;
}

export function dismissNotice(id: number): void {
  notices.update((all) => all.filter((n) => n.id !== id));
}

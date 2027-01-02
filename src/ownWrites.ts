import { normalizePath } from "obsidian";

/** How long to wait for a create event after a write; overwriting a file may send none. */
const EVENT_WAIT_MS = 5 * 60 * 1000;

/** Files the plugin is writing or has just written, with the time each entry expires. */
const pendingWrites = new Map<string, number>();

// Obsidian may report a path with the case used on disk, which can differ from the setting.
const toKey = (path: string) => normalizePath(path).toLowerCase();

function removeExpired(): void {
	const now = Date.now();
	for (const [key, expiresAt] of pendingWrites) {
		if (expiresAt <= now) pendingWrites.delete(key);
	}
}

/** Runs `write` so that the create event it causes can be recognized, even if the event comes first. */
export async function trackOwnWrite(path: string, write: (normalizedPath: string) => Promise<void>): Promise<void> {
	removeExpired();
	const key = toKey(path);
	pendingWrites.set(key, Infinity);
	try {
		await write(normalizePath(path));
	} catch (error) {
		pendingWrites.delete(key);
		throw error;
	}
	// Absent if the event already came
	if (pendingWrites.has(key)) pendingWrites.set(key, Date.now() + EVENT_WAIT_MS);
}

/** Whether a create event is for the plugin's own file. Each write matches one event only. */
export function consumeOwnWrite(path: string): boolean {
	removeExpired();
	return pendingWrites.delete(toKey(path));
}

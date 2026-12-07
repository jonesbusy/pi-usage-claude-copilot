export class TtlCache<K, V> {
	readonly #entries = new Map<K, { expires: number; value: Promise<V> }>();

	readonly ttlMs: number;
	readonly now: () => number;

	constructor(ttlMs: number, now: () => number = Date.now) {
		this.ttlMs = ttlMs;
		this.now = now;
	}

	/** Returns the cached value, or calls load. Concurrent callers share one in-flight load. */
	get(key: K, load: () => Promise<V>, force = false): Promise<V> {
		const entry = this.#entries.get(key);
		if (!force && entry && entry.expires > this.now()) return entry.value;
		const value = load();
		this.#entries.set(key, { expires: this.now() + this.ttlMs, value });
		return value;
	}

	clear(): void {
		this.#entries.clear();
	}
}

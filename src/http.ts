export type FetchFn = typeof fetch;

const TIMEOUT_MS = 10_000;

export async function getJson(fetchFn: FetchFn, url: string, headers: Record<string, string>): Promise<unknown> {
	let response: Response;
	try {
		response = await fetchFn(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
	} catch (error) {
		const name = (error as Error)?.name;
		throw new Error(name === "TimeoutError" ? "request timed out" : "network error");
	}
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	try {
		return await response.json();
	} catch {
		throw new Error("invalid JSON response");
	}
}

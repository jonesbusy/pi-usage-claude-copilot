import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseCopilotUser, type UsageReport } from "./core.ts";
import { type FetchFn, getJson } from "./http.ts";

const USER_URL = "https://api.github.com/copilot_internal/user";
const USER_AGENT = "GitHubCopilotChat/0.35.0";

export interface CopilotOptions {
	authPath?: string;
	fetchFn?: FetchFn;
}

export function defaultPiAuthPath(): string {
	return join(process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent"), "auth.json");
}

/** Reads the GitHub OAuth token from pi's github-copilot login (stored as "refresh"). */
async function readGitHubToken(path: string): Promise<string> {
	let raw: string;
	try {
		raw = await readFile(path, "utf8");
	} catch {
		throw new Error("not logged in to Copilot in pi");
	}
	let entry: { refresh?: unknown } | undefined;
	try {
		entry = (JSON.parse(raw) as Record<string, { refresh?: unknown }>)["github-copilot"];
	} catch {
		throw new Error("unreadable pi auth.json");
	}
	if (!entry || typeof entry.refresh !== "string" || !entry.refresh) {
		throw new Error("not logged in to Copilot in pi");
	}
	return entry.refresh;
}

export async function fetchCopilotUsage(options: CopilotOptions = {}): Promise<UsageReport> {
	const token = await readGitHubToken(options.authPath ?? defaultPiAuthPath());
	const body = await getJson(options.fetchFn ?? fetch, USER_URL, {
		Authorization: `token ${token}`,
		"User-Agent": USER_AGENT,
		Accept: "application/json",
	});
	return { provider: "copilot", ...parseCopilotUser(body) };
}

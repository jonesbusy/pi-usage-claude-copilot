import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseClaudeUsage, type UsageReport } from "./core.ts";
import { type FetchFn, getJson } from "./http.ts";

const BASE_URL = "https://api.anthropic.com/api/oauth";
const OAUTH_BETA = "oauth-2025-04-20";

export interface ClaudeOptions {
	credentialsPath?: string;
	fetchFn?: FetchFn;
	now?: () => number;
}

interface ClaudeCredentials {
	accessToken: string;
	expiresAt?: number;
	subscriptionType?: string;
}

export function defaultClaudeCredentialsPath(): string {
	return join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), ".credentials.json");
}

/** Reads Claude Code's OAuth credentials. Read-only: the token is never refreshed. */
async function readCredentials(path: string): Promise<ClaudeCredentials> {
	let raw: string;
	try {
		raw = await readFile(path, "utf8");
	} catch {
		throw new Error("not logged in to Claude Code");
	}
	let oauth: Partial<ClaudeCredentials> | undefined;
	try {
		oauth = (JSON.parse(raw) as { claudeAiOauth?: Partial<ClaudeCredentials> }).claudeAiOauth;
	} catch {
		throw new Error("unreadable Claude credentials");
	}
	if (!oauth || typeof oauth.accessToken !== "string") throw new Error("not logged in to Claude Code");
	return oauth as ClaudeCredentials;
}

export async function fetchClaudeUsage(options: ClaudeOptions = {}): Promise<UsageReport> {
	const fetchFn = options.fetchFn ?? fetch;
	const now = options.now ?? Date.now;
	const credentials = await readCredentials(options.credentialsPath ?? defaultClaudeCredentialsPath());
	if (typeof credentials.expiresAt === "number" && credentials.expiresAt <= now()) {
		throw new Error("token expired, run Claude Code once to renew");
	}
	const headers = {
		Authorization: `Bearer ${credentials.accessToken}`,
		"anthropic-beta": OAUTH_BETA,
		Accept: "application/json",
	};
	const [usage, profile] = await Promise.all([
		getJson(fetchFn, `${BASE_URL}/usage`, headers),
		getJson(fetchFn, `${BASE_URL}/profile`, headers).catch(() => undefined),
	]);
	const parsed = parseClaudeUsage(usage, profile ?? { subscriptionType: credentials.subscriptionType });
	return { provider: "claude", ...parsed };
}

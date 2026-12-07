import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { TtlCache } from "../src/cache.ts";
import { fetchClaudeUsage } from "../src/claude.ts";
import { fetchCopilotUsage } from "../src/copilot.ts";
import type { FetchFn } from "../src/http.ts";

const fixture = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

async function tempFile(content: string): Promise<string> {
	const path = join(await mkdtemp(join(tmpdir(), "pi-usage-test-")), "creds.json");
	await writeFile(path, content);
	return path;
}

interface Call {
	url: string;
	headers: Record<string, string>;
}

function fakeFetch(routes: Record<string, { status?: number; body: string }>, calls: Call[] = []): FetchFn {
	return (async (url: string | URL | Request, init?: RequestInit) => {
		calls.push({ url: String(url), headers: init?.headers as Record<string, string> });
		const route = routes[String(url)];
		if (!route) return new Response("not found", { status: 404 });
		return new Response(route.body, { status: route.status ?? 200 });
	}) as FetchFn;
}

describe("fetchClaudeUsage", () => {
	it("fetches usage with the OAuth token", async () => {
		const credentialsPath = await tempFile(
			JSON.stringify({ claudeAiOauth: { accessToken: "test-token", expiresAt: 2_000 } }),
		);
		const calls: Call[] = [];
		const fetchFn = fakeFetch(
			{
				"https://api.anthropic.com/api/oauth/usage": { body: await fixture("claude-usage.json") },
				"https://api.anthropic.com/api/oauth/profile": { body: await fixture("claude-profile.json") },
			},
			calls,
		);
		const report = await fetchClaudeUsage({ credentialsPath, fetchFn, now: () => 1_000 });
		assert.equal(report.provider, "claude");
		assert.equal(report.plan, "pro");
		assert.equal(report.rows.length, 2);
		assert.equal(calls[0]?.headers.Authorization, "Bearer test-token");
		assert.equal(calls[0]?.headers["anthropic-beta"], "oauth-2025-04-20");
	});

	it("does not call the API with an expired token", async () => {
		const credentialsPath = await tempFile(JSON.stringify({ claudeAiOauth: { accessToken: "t", expiresAt: 1 } }));
		const calls: Call[] = [];
		await assert.rejects(fetchClaudeUsage({ credentialsPath, fetchFn: fakeFetch({}, calls), now: () => 5 }), /expired/);
		assert.equal(calls.length, 0);
	});

	it("reports a missing login", async () => {
		await assert.rejects(fetchClaudeUsage({ credentialsPath: "/nonexistent/creds.json" }), /not logged in/);
	});

	it("reports HTTP errors", async () => {
		const credentialsPath = await tempFile(JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));
		const fetchFn = fakeFetch({ "https://api.anthropic.com/api/oauth/usage": { status: 401, body: "" } });
		await assert.rejects(fetchClaudeUsage({ credentialsPath, fetchFn }), /HTTP 401/);
	});
});

describe("fetchCopilotUsage", () => {
	it("uses pi's GitHub token", async () => {
		const authPath = await tempFile(JSON.stringify({ "github-copilot": { type: "oauth", refresh: "gh-test", access: "x" } }));
		const calls: Call[] = [];
		const fetchFn = fakeFetch(
			{ "https://api.github.com/copilot_internal/user": { body: await fixture("copilot-user.json") } },
			calls,
		);
		const report = await fetchCopilotUsage({ authPath, fetchFn });
		assert.equal(report.provider, "copilot");
		assert.equal(report.rows[0]?.percent, 25);
		assert.equal(calls[0]?.headers.Authorization, "token gh-test");
	});

	it("reports a missing login", async () => {
		const authPath = await tempFile(JSON.stringify({ openrouter: {} }));
		await assert.rejects(fetchCopilotUsage({ authPath }), /not logged in/);
	});
});

describe("TtlCache", () => {
	it("caches until the TTL expires", async () => {
		let time = 0;
		let loads = 0;
		const cache = new TtlCache<string, number>(60, () => time);
		const load = async () => ++loads;
		assert.equal(await cache.get("a", load), 1);
		assert.equal(await cache.get("a", load), 1);
		time = 61;
		assert.equal(await cache.get("a", load), 2);
		assert.equal(await cache.get("a", load, true), 3);
	});
});

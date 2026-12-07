import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
	formatBar,
	formatDuration,
	formatReport,
	formatStatus,
	parseClaudeUsage,
	parseCopilotUser,
	providerForModel,
} from "../src/core.ts";

const fixture = (name: string): unknown =>
	JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

const NOW = Date.parse("2026-12-07T10:00:00Z");

describe("providerForModel", () => {
	it("maps Claude and Copilot providers", () => {
		assert.equal(providerForModel("claude-cli"), "claude");
		assert.equal(providerForModel("claude-bridge"), "claude");
		assert.equal(providerForModel("github-copilot"), "copilot");
	});
	it("ignores other providers", () => {
		assert.equal(providerForModel("anthropic"), undefined);
		assert.equal(providerForModel("openrouter"), undefined);
		assert.equal(providerForModel(undefined), undefined);
	});
});

describe("parseClaudeUsage", () => {
	it("parses windows and plan", () => {
		const result = parseClaudeUsage(fixture("claude-usage.json"), fixture("claude-profile.json"));
		assert.equal(result.plan, "pro");
		assert.deepEqual(result.rows, [
			{ label: "5h", percent: 42.5, resetsAt: "2026-12-07T12:00:00Z", detail: undefined },
			{ label: "7d", percent: 15, resetsAt: "2026-12-10T00:00:00Z", detail: undefined },
		]);
	});
	it("includes enabled extra usage", () => {
		const result = parseClaudeUsage({
			five_hour: { utilization: 10 },
			extra_usage: { is_enabled: true, monthly_limit: 50, used_credits: 5 },
		});
		assert.deepEqual(result.rows[1], { label: "Extra", percent: 10, detail: "5/50" });
	});
	it("rejects unexpected shapes", () => {
		assert.throws(() => parseClaudeUsage(null));
		assert.throws(() => parseClaudeUsage({ foo: 1 }));
	});
});

describe("parseCopilotUser", () => {
	it("parses premium interactions and skips unlimited categories", () => {
		const result = parseCopilotUser(fixture("copilot-user.json"));
		assert.equal(result.plan, "individual pro");
		assert.deepEqual(result.rows, [
			{ label: "Premium", percent: 25, resetsAt: "2027-01-01T00:00:00.000Z", detail: "75/300" },
		]);
	});
	it("falls back to entitlement when percent_remaining is missing", () => {
		const result = parseCopilotUser({
			quota_snapshots: { premium_interactions: { entitlement: 100, quota_remaining: 60 } },
		});
		assert.equal(result.rows[0]?.percent, 40);
	});
	it("reports unlimited premium", () => {
		const result = parseCopilotUser({ quota_snapshots: { premium_interactions: { unlimited: true } } });
		assert.deepEqual(result.rows, [{ label: "Premium", detail: "unlimited" }]);
	});
	it("rejects unexpected shapes", () => {
		assert.throws(() => parseCopilotUser("nope"));
		assert.throws(() => parseCopilotUser({}));
	});
});

describe("formatting", () => {
	it("formats bars", () => {
		assert.equal(formatBar(50, 4), "██░░");
		assert.equal(formatBar(150, 2), "██");
	});
	it("formats durations", () => {
		assert.equal(formatDuration(-1), "now");
		assert.equal(formatDuration(5 * 60_000), "5m");
		assert.equal(formatDuration(125 * 60_000), "2h05m");
		assert.equal(formatDuration(26 * 3_600_000), "1d2h");
	});
	it("formats the footer status", () => {
		const claude = {
			provider: "claude" as const,
			rows: [
				{ label: "5h", percent: 7 },
				{ label: "7d", percent: 95 },
				{ label: "Extra", percent: 1 },
			],
		};
		assert.equal(formatStatus(claude), "Claude 5h ░░░░░ 7% 7d █████ 95%");
		assert.equal(
			formatStatus(claude, (level, text) => `<${level}>${text}`),
			"Claude 5h <ok>░░░░░ 7% 7d <high>█████ 95%",
		);
		assert.equal(formatStatus({ provider: "copilot", rows: [{ label: "Premium", percent: 72 }] }), "Copilot ████░ 72%");
		assert.equal(formatStatus({ provider: "copilot", rows: [{ label: "Premium", detail: "unlimited" }] }), "Copilot Premium ∞");
		assert.equal(formatStatus({ provider: "copilot", rows: [], error: "HTTP 401" }), "Copilot ⚠ HTTP 401");
	});
	it("formats the report", () => {
		const text = formatReport(
			[
				{ provider: "claude", plan: "pro", rows: [{ label: "7d", percent: 10 }] },
				{ provider: "copilot", rows: [], error: "HTTP 401" },
			],
			NOW,
		);
		assert.equal(text, `Claude (pro)\n  7d ${"██"}${"░".repeat(18)} 10%\nCopilot\n  ⚠ HTTP 401`);
	});
});

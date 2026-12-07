export type ProviderId = "claude" | "copilot";

export interface UsageRow {
	label: string;
	/** Used percentage, 0-100. Undefined when unknown or unlimited. */
	percent?: number;
	resetsAt?: string;
	detail?: string;
}

export interface UsageReport {
	provider: ProviderId;
	plan?: string;
	rows: UsageRow[];
	error?: string;
}

export const PROVIDER_LABELS: Record<ProviderId, string> = {
	claude: "Claude",
	copilot: "Copilot",
};

const PROVIDER_MAP: Record<string, ProviderId> = {
	"claude-cli": "claude",
	"claude-bridge": "claude",
	"github-copilot": "copilot",
};

export function providerForModel(provider: string | undefined): ProviderId | undefined {
	return provider ? PROVIDER_MAP[provider] : undefined;
}

type Json = Record<string, unknown>;

function obj(value: unknown): Json | undefined {
	return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : undefined;
}

function num(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function str(value: unknown): string | undefined {
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

function clamp(percent: number): number {
	return Math.min(100, Math.max(0, percent));
}

const CLAUDE_WINDOWS: [key: string, label: string][] = [
	["five_hour", "5h"],
	["seven_day", "7d"],
	["seven_day_opus", "7d Opus"],
	["seven_day_sonnet", "7d Sonnet"],
];

export function parseClaudeUsage(body: unknown, profile?: unknown): Omit<UsageReport, "provider"> {
	const data = obj(body);
	if (!data) throw new Error("unexpected usage response");
	const rows: UsageRow[] = [];
	for (const [key, label] of CLAUDE_WINDOWS) {
		const window = obj(data[key]);
		if (!window) continue;
		const percent = num(window.utilization_precise) ?? num(window.utilization);
		const locked = str(window.locked_reason);
		rows.push({
			label,
			percent: percent === undefined ? undefined : clamp(percent),
			resetsAt: str(window.resets_at),
			detail: locked ? `locked: ${locked}` : undefined,
		});
	}
	const extra = obj(data.extra_usage);
	if (extra?.is_enabled === true) {
		const used = num(extra.used_credits);
		const limit = num(extra.monthly_limit);
		const percent = num(extra.utilization) ?? (used !== undefined && limit ? (used / limit) * 100 : undefined);
		rows.push({
			label: "Extra",
			percent: percent === undefined ? undefined : clamp(percent),
			detail: used !== undefined && limit !== undefined ? `${used}/${limit}` : undefined,
		});
	}
	if (rows.length === 0) throw new Error("no usage windows in response");
	return { plan: claudePlan(profile), rows };
}

function claudePlan(profile: unknown): string | undefined {
	const data = obj(profile);
	const org = obj(data?.organization);
	const type = str(org?.organization_type) ?? str(data?.subscriptionType);
	return type?.replace(/^claude_/, "").replace(/_/g, " ");
}

export function parseCopilotUser(body: unknown): Omit<UsageReport, "provider"> {
	const data = obj(body);
	if (!data) throw new Error("unexpected Copilot response");
	const snapshots = obj(data.quota_snapshots);
	const resetsAt = str(data.quota_reset_date_utc) ?? str(data.quota_reset_date);
	const rows: UsageRow[] = [];
	const categories: [key: string, label: string][] = [
		["premium_interactions", "Premium"],
		["chat", "Chat"],
		["completions", "Completions"],
	];
	for (const [key, label] of categories) {
		const snap = obj(snapshots?.[key]);
		if (!snap) continue;
		if (snap.unlimited === true) {
			if (key === "premium_interactions") rows.push({ label, detail: "unlimited" });
			continue;
		}
		const entitlement = num(snap.entitlement);
		const remaining = num(snap.quota_remaining) ?? num(snap.remaining);
		const percentRemaining = num(snap.percent_remaining);
		let percent: number | undefined;
		if (percentRemaining !== undefined) percent = 100 - percentRemaining;
		else if (entitlement && remaining !== undefined) percent = ((entitlement - remaining) / entitlement) * 100;
		const details: string[] = [];
		if (entitlement !== undefined && remaining !== undefined) {
			details.push(`${Math.round(entitlement - remaining)}/${entitlement}`);
		}
		const overage = num(snap.overage_count);
		if (overage) details.push(`+${overage} overage`);
		rows.push({
			label,
			percent: percent === undefined ? undefined : clamp(percent),
			resetsAt,
			detail: details.join(", ") || undefined,
		});
	}
	if (rows.length === 0) throw new Error("no quota in Copilot response");
	return { plan: str(data.copilot_plan)?.replace(/_/g, " "), rows };
}

export function formatBar(percent: number, width = 10): string {
	const filled = Math.round((clamp(percent) / 100) * width);
	return "█".repeat(filled) + "░".repeat(width - filled);
}

export function formatDuration(ms: number): string {
	if (ms <= 0) return "now";
	const minutes = Math.round(ms / 60_000);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h${String(minutes % 60).padStart(2, "0")}m`;
	const days = Math.floor(hours / 24);
	return `${days}d${hours % 24}h`;
}

export function formatReset(iso: string | undefined, now: number): string | undefined {
	if (!iso) return undefined;
	const time = Date.parse(iso);
	return Number.isNaN(time) ? undefined : formatDuration(time - now);
}

function formatRow(row: UsageRow, now: number, barWidth: number): string {
	const parts = [row.label];
	if (row.percent !== undefined) parts.push(`${formatBar(row.percent, barWidth)} ${Math.round(row.percent)}%`);
	if (row.detail) parts.push(`(${row.detail})`);
	const reset = formatReset(row.resetsAt, now);
	if (reset) parts.push(`↻ ${reset}`);
	return parts.join(" ");
}

export type Level = "ok" | "warn" | "high" | "error";

export function levelFor(percent: number): Level {
	return percent >= 90 ? "high" : percent >= 70 ? "warn" : "ok";
}

/** Short status label used in the footer, so it does not repeat the provider shown next to the model. */
const STATUS_LABELS: Record<ProviderId, string> = { claude: "Claude", copilot: "Copilot" };

/**
 * Compact footer text: one gauge per window that has a percentage.
 * `paint` colors a segment by level (identity when no theme is available).
 */
export function formatStatus(
	report: UsageReport,
	paint: (level: Level, text: string) => string = (_level, text) => text,
): string {
	const name = STATUS_LABELS[report.provider];
	if (report.error) return `${name} ${paint("error", `⚠ ${report.error}`)}`;
	const gauges = report.rows
		.filter((row) => row.percent !== undefined || row.detail === "unlimited")
		.filter((row) => report.provider !== "claude" || row.label === "5h" || row.label === "7d")
		.map((row) => {
			if (row.percent === undefined) return `${row.label} ∞`;
			const gauge = paint(levelFor(row.percent), `${formatBar(row.percent, 5)} ${Math.round(row.percent)}%`);
			return report.provider === "claude" ? `${row.label} ${gauge}` : gauge;
		});
	return gauges.length ? `${name} ${gauges.join(" ")}` : name;
}

/** Multi-line report for /usage. */
export function formatReport(reports: UsageReport[], now = Date.now()): string {
	const lines: string[] = [];
	for (const report of reports) {
		const name = PROVIDER_LABELS[report.provider];
		lines.push(report.plan ? `${name} (${report.plan})` : name);
		if (report.error) {
			lines.push(`  ⚠ ${report.error}`);
			continue;
		}
		for (const row of report.rows) lines.push(`  ${formatRow(row, now, 20)}`);
	}
	return lines.join("\n");
}

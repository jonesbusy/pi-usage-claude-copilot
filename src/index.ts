import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Box, Text } from "@earendil-works/pi-tui";
import { TtlCache } from "./cache.ts";
import { fetchClaudeUsage } from "./claude.ts";
import { fetchCopilotUsage } from "./copilot.ts";
import {
	formatReport,
	formatStatus,
	type Level,
	type ProviderId,
	providerForModel,
	type UsageReport,
} from "./core.ts";

const STATUS_ID = "usage-claude-copilot";
const LEVEL_COLORS = { ok: "success", warn: "warning", high: "error", error: "error" } as const satisfies Record<
	Level,
	string
>;
const ENTRY_TYPE = "usage-claude-copilot-report";
const CACHE_TTL_MS = 60_000;

const FETCHERS: Record<ProviderId, () => Promise<UsageReport>> = {
	claude: () => fetchClaudeUsage(),
	copilot: () => fetchCopilotUsage(),
};

interface ReportEntry {
	text: string;
}

export default function usageExtension(pi: ExtensionAPI) {
	const cache = new TtlCache<ProviderId, UsageReport>(CACHE_TTL_MS);

	const load = (provider: ProviderId, force = false): Promise<UsageReport> =>
		cache.get(
			provider,
			() =>
				FETCHERS[provider]().catch(
					(error: unknown): UsageReport => ({
						provider,
						rows: [],
						error: error instanceof Error ? error.message : String(error),
					}),
				),
			force,
		);

	let generation = 0;
	async function refreshStatus(ctx: ExtensionContext, provider = providerForModel(ctx.model?.provider)) {
		if (!ctx.hasUI) return;
		const current = ++generation;
		if (!provider) {
			ctx.ui.setStatus(STATUS_ID, undefined);
			return;
		}
		const report = await load(provider);
		if (current !== generation) return;
		const theme = ctx.ui.theme;
		ctx.ui.setStatus(
			STATUS_ID,
			formatStatus(report, (level, text) => theme.fg(LEVEL_COLORS[level], text)),
		);
	}

	const safeRefresh = (ctx: ExtensionContext, provider?: ProviderId) => {
		refreshStatus(ctx, provider).catch(() => {});
	};

	pi.on("session_start", (_event, ctx) => safeRefresh(ctx));
	pi.on("model_select", (event, ctx) => safeRefresh(ctx, providerForModel(event.model.provider)));
	pi.on("agent_settled", (_event, ctx) => safeRefresh(ctx));

	pi.registerEntryRenderer<ReportEntry>(ENTRY_TYPE, (entry, _options, theme) => {
		const box = new Box(1, 1, (text) => theme.bg("customMessageBg", text));
		box.addChild(new Text(`${theme.fg("accent", "[usage]")}\n${entry.data?.text ?? ""}`, 0, 0));
		return box;
	});

	pi.registerCommand("usage", {
		description: "Show Claude Code and GitHub Copilot subscription usage",
		handler: async (_args, ctx) => {
			const providers = Object.keys(FETCHERS) as ProviderId[];
			const reports = await Promise.all(providers.map((provider) => load(provider, true)));
			const text = formatReport(reports);
			if (ctx.hasUI) pi.appendEntry<ReportEntry>(ENTRY_TYPE, { text });
			else console.log(text);
			safeRefresh(ctx);
		},
	});
}

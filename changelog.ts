// Hand-maintained "What's new" copy, one entry per released version. Add a new entry (newest
// first) whenever a version is released via `make release`; nothing here bumps itself.
export interface ChangelogEntry {
	version: string;
	highlights: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
	{
		version: "0.5.1",
		highlights: [
			"📊 Budget: the Income, Spending and Surplus cards are now small tables with Current, Planned and, for the current month, Projected month-end figures. Each item counts at its plan or what actually moved, whichever is larger",
			"🎨 Current and projected figures are coloured against the plan, like the budget bars: green, yellow on target, or red",
		],
	},
	{
		version: "0.5.0",
		highlights: [
			"📊 Budget: the Income, Spending and Surplus cards are now small tables with Current, Planned and, for the current month, Projected month-end figures. Each item counts at its plan or what actually moved, whichever is larger",
			"🎨 Current and projected figures are coloured against the plan, like the budget bars: green, yellow on target, or red",
		],
	},
	{
		version: "0.4.0",
		highlights: [
			"📥 Import transactions from a CSV: use the Import button on the Transactions page, match your columns and categories, preview, then import into the month you are viewing",
		],
	},
	{
		version: "0.3.0",
		highlights: [
			"🔄 Multi-device sync: edits made on another device (Obsidian Sync, iCloud and similar) now show up in every open Nestegg page automatically, without reloading the plugin",
		],
	},
	{
		version: "0.2.0",
		highlights: [
			"🏷️ Saved tag sets: name a combination of tags for the expense-by-tag chart, then pick, rename or delete it later",
			"📊 Expenses History: stat tiles (averages, expense ratio, \"want\" spending, highest month), month-over-month change in the bar tooltip, and click a category to see its subcategories. Pie tooltips show the planned amount",
			"🏷️ Every expense needs a \"need\" or \"want\" tag, never both. Rows with broken tags show a warning in Transactions",
		],
	},
	{
		version: "0.1.0",
		highlights: [
			"🎉 First release. Personal finance inside your vault, USD only, stored as plain Markdown notes under a Nestegg/ folder",
			"💸 Transactions: expenses, income, refunds, transfers and debt payments, with categories, subcategories, tags and merchants. Search, filters, bulk delete and reassign, and a phone entry form with a built-in keypad",
			"📅 Budgets: a planned amount per subcategory for each month, compared against what you spent. A new month copies the previous plan",
			"🏦 Accounts: cash accounts with savings buckets, credit cards, loans with interest, payment schedule and progress, and investing accounts valued by dated entries",
			"🏠 Assets: a house, vehicle or metals valued by hand over time. Assets are tracked on their own and never counted as an account",
			"📈 Net worth: assets minus debts, over time and as a breakdown",
			"🧰 Setup lives in the app: manage accounts in the Accounts tab and categories in the Budget tab. A new vault opens the Accounts tab",
			"🩺 Validate data finds damaged or inconsistent notes and offers fixes, optionally on startup. The plugin settings also hold the per-device colour theme",
		],
	},
];

// Release notes appear once after an update: never on first install (nothing seen yet), and never
// again for a version already acknowledged.
export function isUpdateFrom(lastSeen: string | undefined, current: string): boolean {
	return lastSeen !== undefined && lastSeen !== current;
}

export function getChangelogEntry(version: string): ChangelogEntry | undefined {
	return CHANGELOG.find((e) => e.version === version);
}

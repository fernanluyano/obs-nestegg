import { describe, expect, it } from "vitest";
import { buildCategoryIndex } from "../../domain/categories";
import { defaultCategories } from "../../domain/defaults";
import {
	advance, back, canAdvance, chosenRows, importAccounts, initialImportDraft as startDraft, stepProblems,
	withCategory, withColumn, withFile, withIncluded, type ImportContext, type ImportDraft,
} from "../../modal/importDraft";
import { account, tx } from "../helpers/fixtures";

// The Transactions page is on October 2026 unless a test says otherwise.
const initialImportDraft = (ctx: ImportContext, month = "2026-10"): ImportDraft => startDraft(ctx, month);

const categories = defaultCategories();
const index = buildCategoryIndex(categories);

const ctxOf = (existing: ImportContext["existing"] = () => []): ImportContext => ({
	accounts: [account(), account({ name: "Card", accountType: "creditCard" }), account({ name: "Mortgage", accountType: "loan" }), account({ name: "Old", active: false })],
	categories,
	defaultAccount: "Cash Main",
	existing,
	typeOf: (s) => index.typeOf(s),
});

const CSV = [
	"Date,Amount,Category,Tags,Merchant,Note",
	"2026-10-03,-12.50,Groceries,need,Publix,",
	"2026-10-04,100,Salary,,Pay,",
	"2026-10-05,3,Groceries,,Publix,returned",
].join("\n");

const toCategories = (ctx: ImportContext, text = CSV): ImportDraft =>
	advance(advance(withFile(initialImportDraft(ctx), "oct.csv", text), ctx), ctx);

describe("wizard", () => {
	it("starts on the default cash account and offers only accounts that take transactions", () => {
		const ctx = ctxOf();
		expect(initialImportDraft(ctx).account).toBe("Cash Main");
		expect(importAccounts(ctx).map((a) => a.name)).toEqual(["Cash Main", "Card"]);
		expect(initialImportDraft({ ...ctx, defaultAccount: "" }).account).toBe("Cash Main");
		expect(initialImportDraft({ ...ctx, accounts: [] }).account).toBe("");
	});

	it("cannot leave the file step without a file", () => {
		const ctx = ctxOf();
		const draft = initialImportDraft(ctx);
		expect(canAdvance(draft, ctx)).toBe(false);
		expect(advance(draft, ctx)).toBe(draft);
	});

	it("blocks an empty file, then lets a real one through with columns guessed", () => {
		const ctx = ctxOf();
		const empty = withFile(initialImportDraft(ctx), "e.csv", "Date,Amount\n");
		expect(stepProblems(empty, ctx).map((p) => p.kind)).toEqual(["noRows"]);
		expect(canAdvance(empty, ctx)).toBe(false);
		const draft = withFile(initialImportDraft(ctx), "oct.csv", CSV);
		expect(stepProblems(draft, ctx)).toEqual([]);
		expect(draft.map).toMatchObject({ date: 0, amount: 1, category: 2, tags: 3, merchant: 4, note: 5 });
		expect(advance(draft, ctx).step).toBe("columns");
	});

	it("blocks the columns step on missing or reused columns", () => {
		const ctx = ctxOf();
		const onColumns = advance(withFile(initialImportDraft(ctx), "oct.csv", CSV), ctx);
		expect(canAdvance(onColumns, ctx)).toBe(true);
		const missing = withColumn(onColumns, "tags", null);
		expect(stepProblems(missing, ctx)[0]).toMatchObject({ kind: "missingColumns", fields: ["tags"] });
		const reused = withColumn(onColumns, "note", 0);
		expect(stepProblems(reused, ctx)[0]).toMatchObject({ kind: "reusedColumns", fields: ["note"] });
		expect(canAdvance(reused, ctx)).toBe(false);
	});

	it("takes the month from where Import was opened", () => {
		expect(initialImportDraft(ctxOf(), "2026-09").month).toBe("2026-09");
	});

	it("blocks a September file imported from the October page, and lets it through from September", () => {
		const ctx = ctxOf();
		const september = CSV.replace(/2026-10/g, "2026-09");
		const fromOctober = advance(withFile(initialImportDraft(ctx, "2026-10"), "sep.csv", september), ctx);
		expect(fromOctober.step).toBe("columns");
		expect(stepProblems(fromOctober, ctx)).toEqual([{ kind: "wrongMonth", lines: [2, 3, 4], total: 3 }]);
		expect(canAdvance(fromOctober, ctx)).toBe(false);
		expect(advance(fromOctober, ctx)).toBe(fromOctober);

		const fromSeptember = advance(withFile(initialImportDraft(ctx, "2026-09"), "sep.csv", september), ctx);
		expect(stepProblems(fromSeptember, ctx)).toEqual([]);
		expect(canAdvance(fromSeptember, ctx)).toBe(true);
	});

	it("blocks a single stray date in an otherwise right file", () => {
		const ctx = ctxOf();
		const draft = advance(withFile(initialImportDraft(ctx), "x.csv", `${CSV}\n2026-11-01,-5,Groceries,need,X,`), ctx);
		expect(stepProblems(draft, ctx)).toEqual([{ kind: "wrongMonth", lines: [5], total: 1 }]);
	});

	it("still blocks a stray date after going back, fixing nothing, and forward again", () => {
		const ctx = ctxOf();
		const draft = advance(withFile(initialImportDraft(ctx), "x.csv", `${CSV}\n2026-11-01,-5,Groceries,need,X,`), ctx);
		expect(canAdvance(advance(back(draft), ctx), ctx)).toBe(false);
	});

	it("goes from the columns straight to the categories, prefilled", () => {
		const draft = toCategories(ctxOf());
		expect(draft.step).toBe("categories");
		expect(draft.categoryMap).toEqual({ Groceries: "Groceries", Salary: "Salary" });
	});

	it("needs every category matched", () => {
		const ctx = ctxOf();
		let draft = toCategories(ctx, `${CSV}\n2026-10-06,-9,Mystery,want,Shop,`);
		expect(draft.categoryMap.Mystery).toBe("");
		expect(canAdvance(draft, ctx)).toBe(false);
		expect(stepProblems(draft, ctx)).toEqual([]);
		draft = withCategory(draft, "Mystery", "Groceries");
		expect(canAdvance(draft, ctx)).toBe(true);
	});

	it("blocks spending matched to an income category", () => {
		const ctx = ctxOf();
		const draft = withCategory(toCategories(ctx, `${CSV}\n2026-10-06,-9,Mystery,want,Shop,`), "Mystery", "Salary");
		expect(stepProblems(draft, ctx)[0]).toMatchObject({ kind: "wrongKind", lines: [5] });
		expect(canAdvance(draft, ctx)).toBe(false);
	});

	it("blocks an expense without exactly one of need or want, but not income or a refund", () => {
		const ctx = ctxOf();
		const draft = toCategories(ctx, CSV.replace(",need,", ",,"));
		expect(stepProblems(draft, ctx)[0]).toMatchObject({ kind: "needOrWant", lines: [2] });
		expect(canAdvance(draft, ctx)).toBe(false);
		expect(stepProblems(toCategories(ctx), ctx)).toEqual([]);
	});

	it("treats a blank category as a value that must be matched", () => {
		const ctx = ctxOf();
		const draft = toCategories(ctx, `${CSV}\n2026-10-06,-9,,want,Shop,`);
		expect(draft.categoryMap[""]).toBe("");
		expect(canAdvance(draft, ctx)).toBe(false);
	});

	it("previews the plan with duplicates unchecked and imports only what is ticked", () => {
		const existing = [tx({ date: "2026-10-03", amountCents: -1250, merchant: "Publix" })];
		const asked: [string, string][] = [];
		const ctx = ctxOf((account, month) => {
			asked.push([account, month]);
			return existing;
		});
		const draft = advance(toCategories(ctx), ctx);
		expect(draft.step).toBe("preview");
		expect(asked).toEqual([["Cash Main", "2026-10"]]);
		expect(draft.plan!.rows.map((r) => r.duplicate)).toEqual([true, false, false]);
		expect(chosenRows(draft).map((t) => t.amountCents)).toEqual([10000, 300]);
		const ticked = withIncluded(draft, 2, true);
		expect(chosenRows(ticked)).toHaveLength(3);
		expect(chosenRows(withIncluded(ticked, 3, false)).map((t) => t.merchant)).toEqual(["Publix", "Publix"]);
		expect(canAdvance(draft, ctx)).toBe(false);
		expect(stepProblems(draft, ctx)).toEqual([]);
		expect(advance(draft, ctx)).toBe(draft);
	});

	it("has no rows to import before the preview", () => {
		expect(chosenRows(initialImportDraft(ctxOf()))).toEqual([]);
	});

	it("goes back a step and keeps earlier choices when moving forward again", () => {
		const ctx = ctxOf();
		const draft = withCategory(toCategories(ctx, `${CSV}\n2026-10-06,-9,Mystery,want,Shop,`), "Mystery", "Groceries");
		const earlier = back(draft);
		expect(earlier.step).toBe("columns");
		expect(advance(earlier, ctx).categoryMap).toEqual(draft.categoryMap);
		expect(back(initialImportDraft(ctx)).step).toBe("file");
	});
});

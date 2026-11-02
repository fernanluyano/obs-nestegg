import { describe, expect, it } from "vitest";
import { buildCategoryIndex } from "../../domain/categories";
import { defaultCategories } from "../../domain/defaults";
import { distinctCategories, kindMismatches, pickableSubcategories, syncCategoryMap, unassigned } from "../../import/mapping";
import { buildPlan } from "../../import/plan";
import { amountCents, columnProblem, fileProblems, needOrWantProblem, readRows, splitTags, wrongKindProblem, type RawRow } from "../../import/rows";
import { tx } from "../helpers/fixtures";

const index = buildCategoryIndex(defaultCategories());
const typeOf = (s: string) => index.typeOf(s);

const map = { date: 0, amount: 1, category: 2, tags: 3, merchant: 4, note: 5 };
const raw = (over: Partial<RawRow> = {}): RawRow => ({
	line: 2, date: "2026-10-03", amount: "-12.50", category: "Food", tags: ["need"], merchant: "Publix", note: "", ...over,
});
const categoryMap = { Food: "Groceries", Pay: "Salary" };

describe("readRows", () => {
	it("numbers lines from the header, trims and splits tags", () => {
		const rows = readRows([[" 2026-10-03 ", "-12.50", "Food", "Need; #coffee", "Publix", "hi"], ["2026-10-04"]], map);
		expect(rows[0]).toMatchObject({ line: 2, date: "2026-10-03", tags: ["need", "coffee"], merchant: "Publix", note: "hi" });
		expect(rows[1]).toMatchObject({ line: 3, amount: "", tags: [] });
	});

	it("reads optional fields as blank when unmapped", () => {
		const { merchant: _m, note: _n, ...required } = map;
		expect(readRows([["2026-10-03", "1", "c", "need"]], required)[0]).toMatchObject({ merchant: "", note: "" });
	});

	it("splits tags on commas, semicolons, pipes and spaces", () => {
		expect(splitTags("a, b;c|d  e,")).toEqual(["a", "b", "c", "d", "e"]);
	});
});

describe("amountCents", () => {
	it.each([["12", 1200], ["-12", -1200], ["12.5", 1250], ["-12.50", -1250], ["0.07", 7], ["-0.07", -7], ["1.15", 115]])("reads %s", (text, cents) => {
		expect(amountCents(text)).toBe(cents);
	});

	it.each(["", "0", "0.00", "-0", "-0.00", "+5", "$5", "-$5", "(5.00)", "1,000.00", "5.123", "abc", "1e3", "--5"])("rejects %j", (text) => {
		expect(amountCents(text)).toBeNull();
	});
});

describe("fileProblems", () => {
	it("passes a clean file, spending and income alike", () => {
		expect(fileProblems([raw(), raw({ line: 3, date: "2026-10-31", amount: "100" })], "2026-10")).toEqual([]);
	});

	it("rejects a file with no rows", () => {
		expect(fileProblems([], "2026-10")).toEqual([{ kind: "noRows", lines: [], total: 0 }]);
	});

	it("names the first few bad rows and counts the rest", () => {
		const rows = Array.from({ length: 8 }, (_, i) => raw({ line: i + 2, date: "10/03/2026" }));
		expect(fileProblems(rows, "2026-10")).toEqual([{ kind: "badDate", lines: [2, 3, 4, 5, 6], total: 8 }]);
	});

	it("blocks a file whose dates are all in another month", () => {
		const rows = [raw({ date: "2026-09-03" }), raw({ line: 3, date: "2026-09-30" })];
		expect(fileProblems(rows, "2026-10")).toEqual([{ kind: "wrongMonth", lines: [2, 3], total: 2 }]);
	});

	it("blocks a single date outside the month, at either edge", () => {
		const rows = [raw({ date: "2026-10-01" }), raw({ line: 3, date: "2026-09-30" }), raw({ line: 4, date: "2026-11-01" }), raw({ line: 5, date: "2026-10-31" })];
		expect(fileProblems(rows, "2026-10")).toEqual([{ kind: "wrongMonth", lines: [3, 4], total: 2 }]);
	});

	it("does not mistake the same month of another year for the month", () => {
		expect(fileProblems([raw({ date: "2025-10-03" })], "2026-10").map((p) => p.kind)).toEqual(["wrongMonth"]);
	});

	it("rejects impossible dates, zero or unreadable amounts and bad tags", () => {
		const found = fileProblems([
			raw({ line: 2, date: "2026-02-30" }),
			raw({ line: 3, amount: "0" }),
			raw({ line: 4, amount: "$4" }),
			raw({ line: 5, tags: ["need", "want"] }),
			raw({ line: 6, tags: ["Bad Tag!"] }),
		], "2026-10");
		expect(found.map((p) => [p.kind, p.lines])).toEqual([["badDate", [2]], ["badAmount", [3, 4]], ["badTags", [5, 6]]]);
	});

	it("reports an unreadable date as a bad date, not as a wrong month", () => {
		const found = fileProblems([raw({ date: "bad" }), raw({ line: 3, date: "2026-11-01" })], "2026-10");
		expect(found.map((p) => [p.kind, p.lines])).toEqual([["badDate", [2]], ["wrongMonth", [3]]]);
	});

	it("builds column problems with their fields", () => {
		expect(columnProblem("missingColumns", ["date"])).toEqual({ kind: "missingColumns", lines: [], total: 0, fields: ["date"] });
	});
});

describe("needOrWantProblem", () => {
	it("flags only spending under an expense category without exactly one of need or want", () => {
		const rows = [
			raw({ line: 2, tags: [] }),
			raw({ line: 3, category: "Pay", amount: "100", tags: [] }),
			raw({ line: 4, amount: "3", tags: [] }),
			raw({ line: 5, tags: ["want"] }),
			raw({ line: 6, tags: ["coffee"] }),
		];
		expect(needOrWantProblem(rows, categoryMap, typeOf)).toEqual({ kind: "needOrWant", lines: [2, 6], total: 2 });
	});

	it("leaves rows with no category match yet to the count", () => {
		expect(needOrWantProblem([raw({ tags: [] })], { Food: "" }, typeOf)).toBeNull();
	});

	it("is clear when every expense is tagged", () => {
		expect(needOrWantProblem([raw()], categoryMap, typeOf)).toBeNull();
	});
});

describe("mapping", () => {
	const pickable = pickableSubcategories(defaultCategories());

	it("lists distinct categories in file order, blank included", () => {
		expect(distinctCategories([raw({ category: "A" }), raw({ category: "" }), raw({ category: "A" })])).toEqual(["A", ""]);
	});

	it("prefills categories by exact then case-insensitive name, never a blank", () => {
		const synced = syncCategoryMap(["Groceries", "groceries", "Nope", ""], {}, pickable);
		expect(synced).toEqual({ Groceries: "Groceries", groceries: "Groceries", Nope: "", "": "" });
		expect(unassigned(synced)).toBe(2);
	});

	it("keeps an earlier pick that is still pickable and discards one that is not", () => {
		expect(syncCategoryMap(["Nope", "X"], { Nope: "Salary", X: "Gone" }, pickable)).toEqual({ Nope: "Salary", X: "" });
	});

	it("offers only expense and income subcategories", () => {
		expect(new Set(pickable.map((p) => p.type))).toEqual(new Set(["expense", "income"]));
	});

	it("flags spending matched to an income category, and nothing else", () => {
		const rows = [
			raw({ line: 2 }),
			raw({ line: 3, category: "Pay", amount: "100" }),
			raw({ line: 4, category: "Pay", amount: "-100" }),
			raw({ line: 5, amount: "4" }),
		];
		const lines = kindMismatches(rows, categoryMap, typeOf);
		expect(lines).toEqual([4]);
		expect(wrongKindProblem(lines)).toEqual({ kind: "wrongKind", lines: [4], total: 1 });
		expect(wrongKindProblem([])).toBeNull();
	});
});

describe("buildPlan", () => {
	it("keeps the sign from the file: spending negative, income and refunds positive", () => {
		const plan = buildPlan(
			[raw({ tags: ["need", "need"] }), raw({ line: 3, category: "Pay", amount: "100" }), raw({ line: 4, amount: "3" })],
			categoryMap, [],
		);
		expect(plan.rows.map((r) => r.tx.amountCents)).toEqual([-1250, 10000, 300]);
		expect(plan.rows[0].tx).toMatchObject({ subcategory: "Groceries", tags: ["need"], fromTo: "" });
	});

	it("flags rows matching an existing date, amount and merchant", () => {
		const existing = [tx({ date: "2026-10-03", amountCents: -1250, merchant: "Publix" })];
		const plan = buildPlan([raw(), raw({ line: 3, merchant: "Aldi" }), raw({ line: 4, amount: "-9" })], categoryMap, existing);
		expect(plan.rows.map((r) => r.duplicate)).toEqual([true, false, false]);
	});
});

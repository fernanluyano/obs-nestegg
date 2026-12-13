import { describe, expect, it } from "vitest";
import type { BudgetSummary } from "../../domain/budget";
import { budgetCards, metricText, rowTone } from "../../view/budgetCards";

// August 2026: Yoni's vet bills are the whole unbudgeted amount
const august: BudgetSummary = {
	incomePlannedCents: 1005434,
	incomeActualCents: 1005434,
	expensePlannedCents: 1131846,
	expenseActualCents: 1538391,
	expenseLeftCents: 1131846 - 1538391,
	incomeProjectedCents: 1100000,
	expenseProjectedCents: 1600000,
	unbudgetedCents: 495729,
	surplusCents: 1005434 - 1538391,
};

const shown = (summary: BudgetSummary) => budgetCards(summary).map((c) => [c.label, metricText(c.valueCents, c.variant, c.signed), c.hint]);

describe("metricText", () => {
	it("keeps the minus of a negative result and the plus of a positive one when signed", () => {
		expect(metricText(-532957, "negative", true)).toBe("-5,329.57");
		expect(metricText(532957, "positive", true)).toBe("+5,329.57");
	});

	it("drops the sign when not signed and never signs neutral", () => {
		expect(metricText(1538391, "expense", false)).toBe("15,383.91");
		expect(metricText(1000, "neutral", true)).toBe("10.00");
	});
});

describe("rowTone", () => {
	it("is good below the plan for spending and above it for income, on target when equal", () => {
		expect(rowTone(900, 1000, false)).toBe("good");
		expect(rowTone(1100, 1000, false)).toBe("bad");
		expect(rowTone(1100, 1000, true)).toBe("good");
		expect(rowTone(900, 1000, true)).toBe("bad");
		expect(rowTone(1000, 1000, false)).toBe("at");
		expect(rowTone(1000, 1000, true)).toBe("at");
	});
});

describe("budgetCards projection", () => {
	const rowsOf = (cards: ReturnType<typeof budgetCards>) => cards.map((c) => c.rows.map((r) => [r.label, r.cents, r.tone]));

	it("makes income, spending and surplus a current / planned / projected table", () => {
		const cards = budgetCards(august, true);
		expect(rowsOf(cards)).toEqual([
			[["Current", 1005434, "at"], ["Planned", 1005434, "plain"], ["Projected", 1100000, "good"]],
			[["Current", 1538391, "bad"], ["Planned", 1131846, "plain"], ["Projected", 1600000, "bad"]],
			[],
			[["Current", -532957, "bad"], ["Planned", 1005434 - 1131846, "plain"], ["Projected", -500000, "bad"]],
		]);
		expect(cards.map((c) => c.valueCents)).toEqual(budgetCards(august).map((c) => c.valueCents));
	});

	it("keeps the planned figure plain on every card", () => {
		for (const card of budgetCards(august, true)) expect(card.rows.filter((r) => r.label === "Planned").every((r) => r.tone === "plain")).toBe(true);
	});

	it("colours the surplus rows against the planned surplus", () => {
		const surplus = budgetCards({ ...august, surplusCents: 100, incomeProjectedCents: 2000000 }, true)[3];
		expect(surplus.rows.map((r) => r.tone)).toEqual(["good", "plain", "good"]);
	});

	it("leaves the projected row out unless asked for it", () => {
		expect(rowsOf(budgetCards(august)).map((rows) => rows.map(([label]) => label))).toEqual([["Current", "Planned"], ["Current", "Planned"], [], ["Current", "Planned"]]);
	});
});

describe("budgetCards", () => {
	it("shows four cards, each saying what its number is", () => {
		expect(shown(august)).toEqual([
			["Income", "10,054.34", ""],
			["Spending", "15,383.91", ""],
			["Unbudgeted", "4,957.29", "part of the spending, on items with no planned amount"],
			["Surplus", "-5,329.57", ""],
		]);
	});

	it("shows spending as all money out, so the unbudgeted part is inside it", () => {
		const [, spending, unbudgeted] = budgetCards(august);
		expect(spending.valueCents).toBe(august.expenseActualCents);
		expect(unbudgeted.valueCents).toBeLessThanOrEqual(spending.valueCents);
	});

	it("shows surplus as income minus spending and signs it positive when there is money left", () => {
		const surplus = budgetCards({ ...august, incomeActualCents: 2000000, surplusCents: 2000000 - 1538391 })[3];
		expect(metricText(surplus.valueCents, surplus.variant, surplus.signed)).toBe("+4,616.09");
		expect(surplus.variant).toBe("positive");
	});
});

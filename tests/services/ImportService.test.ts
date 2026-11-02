import { describe, expect, it } from "vitest";
import type { Transaction } from "../../domain/types";
import { monthPath } from "../../notes/paths";
import { LedgerError } from "../../services/errors";
import { ImportService } from "../../services/ImportService";
import { accountBalances } from "../../snapshot/queries";
import { validateSnapshot } from "../../validation/validate";
import { tx } from "../helpers/fixtures";
import { loadedLedger } from "../helpers/ledgerFixture";

const row = (over: Partial<Transaction> = {}): Transaction => tx({ date: "2026-11-03", merchant: "Publix", amountCents: -1000, tags: ["need"], ...over });

const months = (ledger: Awaited<ReturnType<typeof loadedLedger>>["ledger"]) =>
	ledger.snapshot.months.filter((m) => m.account === "Cash Main" && m.month === "2026-11");

describe("ImportService.importMonth", () => {
	it("creates the month file with every row", async () => {
		const { ledger, vault } = await loadedLedger();
		await new ImportService(ledger.store).importMonth("Cash Main", "2026-11", [row(), row({ merchant: "Aldi", amountCents: -500 })]);
		expect(vault.files.has(monthPath("Cash Main", "2026-11"))).toBe(true);
		expect(months(ledger)[0].transactions.map((t) => t.merchant)).toEqual(["Publix", "Aldi"]);
		expect(validateSnapshot(ledger.snapshot)).toEqual([]);
	});

	it("adds to an existing month and moves the balance", async () => {
		const { ledger } = await loadedLedger();
		const service = new ImportService(ledger.store);
		const before = accountBalances(ledger.snapshot).find((b) => b.account.name === "Cash Main")!.balanceCents;
		await ledger.transactions.add({ ...row({ merchant: "First" }), account: "Cash Main" });
		await service.importMonth("Cash Main", "2026-11", [row({ amountCents: -2500 }), row({ subcategory: "Salary", amountCents: 10000, merchant: "Pay", tags: [] })]);
		expect(months(ledger)[0].transactions).toHaveLength(3);
		expect(months(ledger)[0].stored).toMatchObject({ incomeCents: 10000, expenseCents: 3500 });
		expect(accountBalances(ledger.snapshot).find((b) => b.account.name === "Cash Main")!.balanceCents).toBe(before - 1000 - 2500 + 10000);
	});

	it("refuses September rows imported into October and writes nothing", async () => {
		const { ledger, vault } = await loadedLedger();
		const files = new Map(vault.files);
		const rows = [row({ date: "2026-09-03" }), row({ date: "2026-09-30" })];
		await expect(new ImportService(ledger.store).importMonth("Cash Main", "2026-10", rows)).rejects.toThrow("2026-09-03 is not in 2026-10");
		expect(vault.files).toEqual(files);
		expect(vault.files.has(monthPath("Cash Main", "2026-09"))).toBe(false);
	});

	it("does not write anything when one row is invalid", async () => {
		const { ledger, vault } = await loadedLedger();
		const files = new Map(vault.files);
		const rows = [row(), row({ subcategory: "Nope" })];
		await expect(new ImportService(ledger.store).importMonth("Cash Main", "2026-11", rows)).rejects.toThrow(LedgerError);
		expect(vault.files).toEqual(files);
	});

	it.each([
		["no rows", [] as Transaction[], "no rows"],
		["a date outside the month", [row({ date: "2026-12-01" })], "not in 2026-11"],
		["an expense without need or want", [row({ tags: [] })], "invalid tags"],
		["both need and want", [row({ tags: ["need", "want"] })], "invalidTags"],
		["a zero amount", [row({ amountCents: 0 })], "the amount is zero"],
		["spending under an income subcategory", [row({ subcategory: "Salary", amountCents: -500, tags: [] })], "income subcategory"],
		["an unknown subcategory",[row({ subcategory: "Nope" })], "unknownSubcategory"],
	])("refuses %s", async (_name, rows, message) => {
		const { ledger } = await loadedLedger();
		await expect(new ImportService(ledger.store).importMonth("Cash Main", "2026-11", rows)).rejects.toThrow(message);
	});

	it("lets income and refunds through without need or want", async () => {
		const { ledger } = await loadedLedger();
		await new ImportService(ledger.store).importMonth("Cash Main", "2026-11", [row({ amountCents: 700, tags: [] })]);
		expect(months(ledger)[0].transactions).toHaveLength(1);
	});

	describe("available funds", () => {
		async function bucketed() {
			const fixture = await loadedLedger();
			await fixture.ledger.buckets.create("Cash Main", "Emergency Fund");
			await fixture.ledger.buckets.moveIn("Cash Main", "Emergency Fund", 100000);
			return fixture;
		}

		it("refuses the whole import when its net outflow needs bucket money", async () => {
			const { ledger, vault } = await bucketed();
			const files = new Map(vault.files);
			await expect(new ImportService(ledger.store).importMonth("Cash Main", "2026-11", [row({ amountCents: -60000 }), row({ amountCents: -60000 })])).rejects.toThrow(
				"Cannot import: available in Cash Main is $1,000.00, this needs $1,200.00. Your buckets hold $1,000.00. Move money out of a bucket to cover it.",
			);
			expect(vault.files).toEqual(files);
		});

		it("refuses as plain not enough funds when the balance could not cover it either", async () => {
			const { ledger } = await bucketed();
			await expect(new ImportService(ledger.store).importMonth("Cash Main", "2026-11", [row({ amountCents: -250000 })])).rejects.toThrow("not enough funds in Cash Main");
		});

		it("allows up to what is available, counting income in the same import", async () => {
			const { ledger } = await bucketed();
			await new ImportService(ledger.store).importMonth("Cash Main", "2026-11", [
				row({ amountCents: -150000 }), row({ subcategory: "Salary", amountCents: 50000, tags: [] }),
			]);
			expect(months(ledger)[0].transactions).toHaveLength(2);
		});

		it("does not apply to a credit card", async () => {
			const { ledger } = await loadedLedger();
			await new ImportService(ledger.store).importMonth("Card", "2026-11", [row({ amountCents: -500000 })]);
			expect(ledger.snapshot.months.some((m) => m.account === "Card")).toBe(true);
		});
	});

	it("refuses an unknown account", async () => {
		const { ledger } = await loadedLedger();
		await expect(new ImportService(ledger.store).importMonth("Nowhere", "2026-11", [row()])).rejects.toThrow("unknownAccount");
	});

	it("explains a month file it cannot edit and leaves it as it was", async () => {
		const { ledger, vault } = await loadedLedger();
		await ledger.transactions.add({ ...row(), account: "Cash Main" });
		const path = monthPath("Cash Main", "2026-11");
		vault.files.set(path, vault.files.get(path)!.replace("| 2026-11-03 |", "| not-a-date |"));
		await expect(new ImportService(ledger.store).importMonth("Cash Main", "2026-11", [row({ merchant: "New" })])).rejects.toThrow("Cannot import: Refusing to edit");
	});

	it("passes other write failures through untouched", async () => {
		const { ledger, vault } = await loadedLedger();
		vault.failOn("create", monthPath("Cash Main", "2026-11"), new Error("disk full"));
		await expect(new ImportService(ledger.store).importMonth("Cash Main", "2026-11", [row()])).rejects.toThrow("disk full");
	});
});

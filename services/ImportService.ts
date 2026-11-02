import { currentBalance } from "../domain/accounts";
import { outflowProblem } from "../domain/buckets";
import { monthOf } from "../domain/dates";
import { entryProblem } from "../domain/entryRules";
import { formatCents } from "../domain/money";
import { normalizeTags } from "../domain/names";
import { tagProblem } from "../domain/tagRules";
import type { LedgerEntry, Transaction } from "../domain/types";
import { MonthEditError, buildMonthNote, editMonthNote } from "../notes/monthNote";
import { monthPath } from "../notes/paths";
import { accountsOf } from "../snapshot/queries";
import { accountTransactions } from "../snapshot/snapshot";
import { syncBalances } from "./balances";
import { LedgerError } from "./errors";
import type { LedgerStore } from "./LedgerStore";

// Writes a whole imported month into one account's file in a single write, so it lands completely
// or not at all. Rows are held to the same rules as the entry form, including the available-funds
// guard: any violation stops the whole import.
export class ImportService {
	constructor(private store: LedgerStore) {}

	async importMonth(account: string, month: string, rows: Transaction[]): Promise<void> {
		if (rows.length === 0) throw new LedgerError("Cannot import: there are no rows to import");
		const txs = rows.map((r) => ({ ...r, merchant: r.merchant.trim(), tags: normalizeTags(r.tags) }));
		this.check(account, month, txs);
		this.guardAvailable(account, txs);

		const { port, snapshot, index } = this.store;
		const path = snapshot.months.find((m) => m.account === account && m.month === month)?.path ?? monthPath(account, month);
		try {
			if (port.exists(path)) {
				await port.modify(path, (content) => txs.reduce((text, tx) => editMonthNote(text, { kind: "add", tx }, index), content));
			} else {
				await port.create(path, buildMonthNote({ account, month }, txs, index));
			}
		} catch (e) {
			if (e instanceof MonthEditError) throw new LedgerError(`Cannot import: ${e.message}`);
			throw e;
		}
		await this.store.reload([month]);
		await syncBalances(this.store, [account]);
	}

	// The entry form's rule, applied to the import as a whole: the net outflow of all its rows may not
	// leave available below zero. TransactionService keeps its own copy private, so this one is separate.
	private guardAvailable(account: string, txs: Transaction[]): void {
		const record = this.store.snapshot.accounts.find((a) => a.account.name === account);
		if (!record || record.account.accountType !== "cash") return;
		const rows = accountTransactions(this.store.snapshot, account);
		const before = currentBalance(record.account, rows);
		const outflow = before - currentBalance(record.account, [...rows, ...txs]);
		const problem = outflowProblem(before, record.buckets, outflow);
		if (!problem) return;
		if (problem.kind === "notEnoughFunds") throw new LedgerError(`Cannot import: not enough funds in ${account}`);
		throw new LedgerError(
			`Cannot import: available in ${account} is $${formatCents(problem.availableCents)}, this needs $${formatCents(problem.needsCents)}. ` +
			`Your buckets hold $${formatCents(problem.bucketsCents)}. Move money out of a bucket to cover it.`,
		);
	}

	private check(account: string, month: string, txs: Transaction[]): void {
		const ctx = { accounts: accountsOf(this.store.snapshot), index: this.store.index };
		for (const tx of txs) {
			const entry: LedgerEntry = { ...tx, account };
			const problem = entryProblem(entry, ctx);
			if (problem) throw new LedgerError(`Cannot import: ${tx.date} ${tx.merchant || tx.subcategory}: ${problem}`);
			if (monthOf(tx.date) !== month) throw new LedgerError(`Cannot import: ${tx.date} is not in ${month}`);
			if (tx.amountCents === 0) throw new LedgerError(`Cannot import: ${tx.date} ${tx.merchant || tx.subcategory}: the amount is zero`);
			const kind = this.store.index.typeOf(tx.subcategory);
			if (kind === "income" && tx.amountCents < 0) {
				throw new LedgerError(`Cannot import: ${tx.date} ${tx.merchant || tx.subcategory}: spending cannot go under an income subcategory`);
			}
			const spending = kind === "expense" && tx.amountCents < 0;
			if (tagProblem(tx.tags, { requireNeedOrWant: spending })) {
				throw new LedgerError(`Cannot import: ${tx.date} ${tx.merchant || tx.subcategory}: invalid tags`);
			}
		}
	}
}

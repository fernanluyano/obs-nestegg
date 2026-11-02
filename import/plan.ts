import { normalizeTags } from "../domain/names";
import type { Transaction } from "../domain/types";
import { amountCents, type RawRow } from "./rows";
import type { CategoryMap } from "./mapping";

export interface PlanRow {
	line: number;
	tx: Transaction;
	duplicate: boolean; // same date, amount and merchant as a row already in the account's month
}

export interface ImportPlan {
	rows: PlanRow[];
}

const keyOf = (tx: Pick<Transaction, "date" | "amountCents" | "merchant">) => `${tx.date}|${tx.amountCents}|${tx.merchant.trim()}`;

// Expects rows that already passed every check, so an unreadable amount is a caller bug.
export function buildPlan(rows: RawRow[], categoryMap: CategoryMap, existing: Transaction[]): ImportPlan {
	const known = new Set(existing.map(keyOf));
	return {
		rows: rows.map((r) => {
			const tx: Transaction = {
				date: r.date,
				merchant: r.merchant,
				subcategory: categoryMap[r.category],
				amountCents: amountCents(r.amount)!,
				note: r.note,
				tags: normalizeTags(r.tags),
				fromTo: "",
			};
			return { line: r.line, tx, duplicate: known.has(keyOf(tx)) };
		}),
	};
}

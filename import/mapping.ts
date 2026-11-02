import type { Category, TransactionType } from "../domain/types";
import { amountCents, type RawRow } from "./rows";

export type CategoryMap = Record<string, string>;

// Each distinct category once, in the order it first appears. A blank cell is the value "".
export function distinctCategories(rows: RawRow[]): string[] {
	return [...new Set(rows.map((r) => r.category))];
}

export interface Pickable {
	name: string;
	type: TransactionType;
}

// Only subcategories rows can use: transfers and loan payments are not imported.
export function pickableSubcategories(categories: Category[]): Pickable[] {
	return categories.flatMap((c) => c.subcategories.filter((s) => s.type === "expense" || s.type === "income"));
}

// Exact names first, then case-insensitive ones; a blank value is never guessed.
export function syncCategoryMap(values: string[], previous: CategoryMap, pickable: Pickable[]): CategoryMap {
	const names = new Set(pickable.map((p) => p.name));
	const byLower = new Map(pickable.map((p) => [p.name.toLowerCase(), p.name]));
	return Object.fromEntries(
		values.map((v) => {
			if (names.has(previous[v])) return [v, previous[v]];
			if (v === "") return [v, ""];
			return [v, names.has(v) ? v : (byLower.get(v.toLowerCase()) ?? "")];
		}),
	);
}

export const unassigned = (map: Record<string, string>): number => Object.values(map).filter((v) => v === "").length;

// Spending (a negative amount) needs an expense subcategory. A positive amount fits either kind:
// income under an income subcategory, a refund under an expense one.
export function kindMismatches(rows: RawRow[], categoryMap: CategoryMap, typeOfSub: (sub: string) => TransactionType | undefined): number[] {
	return rows.filter((r) => amountCents(r.amount)! < 0 && typeOfSub(categoryMap[r.category]) === "income").map((r) => r.line);
}

import { isIsoDate, monthOf } from "../domain/dates";
import { parseCents } from "../domain/money";
import { normalizeTag } from "../domain/names";
import { tagProblem } from "../domain/tagRules";
import type { TransactionType } from "../domain/types";
import type { ColumnMap, ImportField } from "./columns";

export interface RawRow {
	line: number; // line in the file, counting the header as line 1
	date: string;
	amount: string;
	category: string;
	tags: string[];
	merchant: string;
	note: string;
}

export type ProblemKind =
	| "noRows"
	| "missingColumns"
	| "reusedColumns"
	| "badDate"
	| "badAmount"
	| "badTags"
	| "wrongMonth"
	| "needOrWant"
	| "wrongKind";

export interface Problem {
	kind: ProblemKind;
	lines: number[]; // the first few offending lines
	total: number; // how many rows are offending
	fields?: ImportField[];
}

const SHOWN_LINES = 5;
const AMOUNT_RE = /^-?\d+(\.\d{1,2})?$/;
const TAG_SPLIT_RE = /[,;|\s]+/;

const problem = (kind: ProblemKind, lines: number[], fields?: ImportField[]): Problem => ({
	kind,
	lines: lines.slice(0, SHOWN_LINES),
	total: lines.length,
	...(fields ? { fields } : {}),
});

export function splitTags(cell: string): string[] {
	return cell.split(TAG_SPLIT_RE).map(normalizeTag).filter((tag) => tag !== "");
}

export function readRows(body: string[][], map: ColumnMap): RawRow[] {
	const cell = (row: string[], field: ImportField): string => {
		const column = map[field];
		return column === undefined ? "" : (row[column] ?? "").trim();
	};
	return body.map((row, i) => ({
		line: i + 2,
		date: cell(row, "date"),
		amount: cell(row, "amount"),
		category: cell(row, "category"),
		tags: splitTags(cell(row, "tags")),
		merchant: cell(row, "merchant"),
		note: cell(row, "note"),
	}));
}

// Signed as stored: negative spends, positive is income or a refund. Plain numbers like -12.50 or
// 100 only: no plus sign, currency symbol or thousands separator, and never zero.
export function amountCents(text: string): number | null {
	if (!AMOUNT_RE.test(text)) return null;
	const cents = parseCents(text);
	return cents !== null && cents !== 0 ? cents : null;
}

const linesWhere = (rows: RawRow[], bad: (row: RawRow) => boolean) => rows.filter(bad).map((r) => r.line);

// What is wrong with the file before any category is known. Every date must read and fall in
// the month being imported into; a date that does not read is reported as such, not as a wrong month.
export function fileProblems(rows: RawRow[], month: string): Problem[] {
	if (rows.length === 0) return [problem("noRows", [])];
	const found: Problem[] = [];
	const badDates = linesWhere(rows, (r) => !isIsoDate(r.date));
	if (badDates.length > 0) found.push(problem("badDate", badDates));
	const badAmounts = linesWhere(rows, (r) => amountCents(r.amount) === null);
	if (badAmounts.length > 0) found.push(problem("badAmount", badAmounts));
	const badTags = linesWhere(rows, (r) => tagProblem(r.tags) !== null);
	if (badTags.length > 0) found.push(problem("badTags", badTags));
	const elsewhere = linesWhere(rows, (r) => isIsoDate(r.date) && monthOf(r.date) !== month);
	if (elsewhere.length > 0) found.push(problem("wrongMonth", elsewhere));
	return found;
}

// Spending (a negative amount under an expense category) carries exactly one of need or want;
// income and refunds need neither.
export function needOrWantProblem(rows: RawRow[], categoryMap: Record<string, string>, typeOf: (sub: string) => TransactionType | undefined): Problem | null {
	const lines = linesWhere(rows, (r) =>
		amountCents(r.amount)! < 0 && typeOf(categoryMap[r.category]) === "expense" && tagProblem(r.tags, { requireNeedOrWant: true }) !== null);
	return lines.length === 0 ? null : problem("needOrWant", lines);
}

export function wrongKindProblem(badLines: number[]): Problem | null {
	return badLines.length === 0 ? null : problem("wrongKind", badLines);
}

export const columnProblem = (kind: "missingColumns" | "reusedColumns", fields: ImportField[]): Problem => problem(kind, [], fields);

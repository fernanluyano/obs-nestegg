import { describe, expect, it } from "vitest";
import { guessColumns, missingFields, reusedColumns } from "../../import/columns";
import { parseCsv } from "../../import/csv";

describe("parseCsv", () => {
	it("reads plain rows and skips blank lines", () => {
		expect(parseCsv("a,b\n1,2\n\n3,4\n").rows).toEqual([["a", "b"], ["1", "2"], ["3", "4"]]);
	});

	it("drops a BOM and handles CRLF and lone CR", () => {
		expect(parseCsv("﻿a,b\r\n1,2\r3,4").rows).toEqual([["a", "b"], ["1", "2"], ["3", "4"]]);
	});

	it("keeps delimiters, quotes and line breaks inside quoted fields", () => {
		expect(parseCsv('a,b\n"x, y","say ""hi"""\n"two\nlines",z').rows).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["two\nlines", "z"]]);
	});

	it("sniffs the delimiter outside quotes", () => {
		expect(parseCsv("a;b;c\n1;2;3").delimiter).toBe(";");
		expect(parseCsv("a\tb\n1\t2").delimiter).toBe("\t");
		expect(parseCsv("a|b\n1|2").delimiter).toBe("|");
		expect(parseCsv('"a,b,c";d\n1;2').delimiter).toBe(";");
		expect(parseCsv("single\nvalue").delimiter).toBe(",");
	});

	it("keeps a last row with no trailing newline and an empty trailing cell", () => {
		expect(parseCsv("a,b\n1,").rows).toEqual([["a", "b"], ["1", ""]]);
	});

	it("treats a quote in the middle of a cell as text", () => {
		expect(parseCsv('a,b\n5"x,y').rows[1]).toEqual(['5"x', "y"]);
	});

	it("returns no rows for empty text", () => {
		expect(parseCsv("").rows).toEqual([]);
	});
});

describe("guessColumns", () => {
	it("maps headers by exact name, then by containing a hint", () => {
		const map = guessColumns(["Transaction Date", "Payee", "Amount", "Category", "Tags", "Memo"]);
		expect(map).toEqual({ date: 0, merchant: 1, amount: 2, category: 3, tags: 4, note: 5 });
	});

	it("prefers an exact header and never reuses a column", () => {
		const map = guessColumns(["Date", "Posted date", "Amount", "Category", "Tags"]);
		expect(map.date).toBe(0);
		expect(reusedColumns(map)).toEqual([]);
	});

	it("leaves unknown fields unmapped", () => {
		const map = guessColumns(["when", "how much"]);
		expect(missingFields(map)).toEqual(["date", "amount", "category", "tags"]);
	});

	it("reports a column used by two fields", () => {
		expect(reusedColumns({ date: 1, amount: 1, category: 2 })).toEqual(["amount"]);
	});
});

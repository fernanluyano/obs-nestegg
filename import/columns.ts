export const REQUIRED_FIELDS = ["date", "amount", "category", "tags"] as const;
export const OPTIONAL_FIELDS = ["merchant", "note"] as const;
export const IMPORT_FIELDS = [...REQUIRED_FIELDS, ...OPTIONAL_FIELDS] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number];

// Column index per field; absent means not mapped.
export type ColumnMap = Partial<Record<ImportField, number>>;

const HINTS: Record<ImportField, string[]> = {
	date: ["date", "posted", "transaction date"],
	amount: ["amount", "value", "sum"],
	category: ["category", "subcategory"],
	tags: ["tags", "tag", "labels", "label"],
	merchant: ["merchant", "payee", "description", "name", "vendor"],
	note: ["note", "notes", "memo", "comment"],
};

const clean = (header: string) => header.trim().toLowerCase();

// Exact header names first, then headers that merely contain a hint; a column is taken once.
export function guessColumns(headers: string[]): ColumnMap {
	const names = headers.map(clean);
	const map: ColumnMap = {};
	const taken = new Set<number>();
	const claim = (field: ImportField, matches: (name: string, hint: string) => boolean) => {
		if (map[field] !== undefined) return;
		for (const hint of HINTS[field]) {
			const at = names.findIndex((name, i) => !taken.has(i) && matches(name, hint));
			if (at < 0) continue;
			map[field] = at;
			taken.add(at);
			return;
		}
	};
	for (const field of IMPORT_FIELDS) claim(field, (name, hint) => name === hint);
	for (const field of IMPORT_FIELDS) claim(field, (name, hint) => name.includes(hint));
	return map;
}

export function missingFields(map: ColumnMap): ImportField[] {
	return REQUIRED_FIELDS.filter((field) => map[field] === undefined);
}

// Two fields reading the same column is almost always a mapping slip.
export function reusedColumns(map: ColumnMap): ImportField[] {
	const seen = new Set<number>();
	const reused: ImportField[] = [];
	for (const field of IMPORT_FIELDS) {
		const at = map[field];
		if (at === undefined) continue;
		if (seen.has(at)) reused.push(field);
		seen.add(at);
	}
	return reused;
}

export interface ParsedCsv {
	delimiter: string;
	rows: string[][];
}

const DELIMITERS = [",", ";", "\t", "|"];

// Counts each candidate on the first line outside quotes; the most frequent wins, a comma on a tie.
function sniffDelimiter(text: string): string {
	const counts = new Map(DELIMITERS.map((d) => [d, 0]));
	let quoted = false;
	for (const ch of text) {
		if (ch === '"') quoted = !quoted;
		else if (!quoted && (ch === "\n" || ch === "\r")) break;
		else if (!quoted && counts.has(ch)) counts.set(ch, counts.get(ch)! + 1);
	}
	return DELIMITERS.reduce((best, d) => (counts.get(d)! > counts.get(best)! ? d : best), ",");
}

// Quoted fields may hold the delimiter, line breaks and "" for a quote. A leading BOM is dropped and
// lines that are entirely blank are skipped.
export function parseCsv(raw: string): ParsedCsv {
	const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
	const delimiter = sniffDelimiter(text);
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = "";
	let quoted = false;

	const endCell = () => {
		row.push(cell);
		cell = "";
	};
	const endRow = () => {
		endCell();
		if (row.some((c) => c.trim() !== "")) rows.push(row);
		row = [];
	};

	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quoted) {
			if (ch !== '"') cell += ch;
			else if (text[i + 1] === '"') {
				cell += '"';
				i++;
			} else quoted = false;
		} else if (ch === '"' && cell === "") quoted = true;
		else if (ch === delimiter) endCell();
		else if (ch === "\n") endRow();
		else if (ch === "\r") {
			if (text[i + 1] === "\n") i++;
			endRow();
		} else cell += ch;
	}
	if (cell !== "" || row.length > 0) endRow();
	return { delimiter, rows };
}

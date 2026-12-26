// SPDX-License-Identifier: MIT
function label(value: unknown, max: number, field: string) {
	if (typeof value !== "string" || !value || value.length > max || value.trim() !== value ||
		/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(value))
		throw new Error(`${field}: use 1–${max} characters of single-line text without outer spaces.`);
	return value;
}

function list(value: unknown, max: number, field: string): unknown[] {
	if (!Array.isArray(value) || !value.length || value.length > max)
		throw new Error(`${field}: expected 1–${max} entries.`);
	return Array.from(value);
}

// Both worker input and inline JSON are untrusted. Keep the result JSON-safe.
export function analysis(input: unknown) {
	if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Expected an analysis object.");
	const data = input as Record<string, unknown>;
	if (Object.keys(data).some(key => !["kind", "title", "dimensions", "measure", "currency", "rows"].includes(key)))
		throw new Error("Unexpected analysis field.");
	const title = label(data.title, 100, "Title");
	const measure = label(data.measure, 32, "Measure");
	const dimensions = list(data.dimensions, 5, "Dimensions").map(d => label(d, 32, "Dimension"));
	if (new Set([...dimensions, measure].map(s => s.toLowerCase())).size !== dimensions.length + 1)
		throw new Error("Use distinct names for the dimensions and measure.");
	const currency = label(data.currency, 3, "Currency");
	if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Use a three-letter uppercase currency code.");
	const rows = list(data.rows, 200, "Rows").map((row, i) => {
		const field = `Row ${i + 1}`;
		if (!Array.isArray(row) || row.length !== dimensions.length + 1)
			throw new Error(`${field}: provide each dimension in order followed by one amount.`);
		const values = dimensions.map((_, j) => label(row[j], 60, field));
		const amount = label(row[dimensions.length], 20, field);
		if (!/^-?\d{1,16}(?:\.\d{1,2})?$/.test(amount))
			throw new Error(`${field}: use an amount string with up to 16 whole digits and at most two decimal places.`);
		return [...values, amount];
	});
	return { title, dimensions, measure, currency, rows };
}

export function cents(amount: string) {
	const [whole, fraction = ""] = amount.split(".");
	return BigInt(whole + fraction.padEnd(2, "0"));
}

export function decimal(value: bigint) {
	const digits = (value < 0n ? -value : value).toString().padStart(3, "0");
	return `${value < 0n ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export function pivot(rows: string[][], dimension: number) {
	const groups = new Map<string, { count: number; sum: bigint }>();
	let total = 0n;
	for (const row of rows) {
		const key = row[dimension]!;
		const group = groups.get(key) ?? { count: 0, sum: 0n };
		const amount = cents(row[row.length - 1]!);
		group.count++;
		group.sum += amount;
		total += amount;
		groups.set(key, group);
	}
	return { total, groups: Array.from(groups, ([name, group]) => ({ name, ...group })) };
}

// Never truncate categories: fall back to grouped totals if the matrix is too wide.
export function crossTab(rows: string[][], dimension: number, split: number) {
	const columns = [...new Set(rows.map(row => row[split]!))];
	if (columns.length > 12) return null;
	const cells = new Map<string, Map<string, bigint>>();
	for (const row of rows) {
		const key = row[dimension]!;
		const field = row[split]!;
		const group = cells.get(key) ?? new Map<string, bigint>();
		group.set(field, (group.get(field) ?? 0n) + cents(row[row.length - 1]!));
		cells.set(key, group);
	}
	return { columns, cells };
}

export type Entry = { date: string; person: string; metric: string; value: string; detail: string };
const fields = ["date", "person", "metric", "value", "detail"] as const;
export const weight = "Weight (kg)",
	wordle = "Wordle";
export function validDate(day: string) {
	return (
		/^\d{4}-\d\d-\d\d$/.test(day) &&
		Number.isFinite(Date.parse(day)) &&
		new Date(day).toISOString().slice(0, 10) === day
	);
}
export function check(r: Entry) {
	if (!validDate(r.date)) throw Error("Use a valid YYYY-MM-DD date.");
	for (const field of ["person", "metric", "detail"] as const) {
		const s = r[field];
		if (
			(field !== "detail" && !s) ||
			s.length > (field === "detail" ? 80 : 60) ||
			s !== s.trim() ||
			/^[=+@-]|[,"\p{Cc}]/u.test(s)
		)
			throw Error(`Invalid ${field}. Use short plain text without commas, quotes or formula prefixes.`);
	}
	if (r.metric === wordle) {
		if (!/^[1-6X]$/.test(r.value)) throw Error("Enter 1–6 guesses or X.");
	} else if (!/^-?\d+(\.\d+)?$/.test(r.value) || r.value.length > 20 || (r.metric === weight && Number(r.value) <= 0))
		throw Error("Enter a decimal number. Weight must be positive.");
}
export function key(r: Entry) {
	return fields.map((f) => r[f]).join(",");
}
export function merge(old: readonly Entry[], incoming: readonly Entry[]) {
	const map = new Map(old.map((r) => [key(r), r]));
	for (const r of incoming) {
		check(r);
		map.set(key(r), r);
	}
	if (map.size > 5000) throw Error("Limit: 5,000 entries per tracker.");
	return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}
const header = fields.join(",");
export function csv(rows: readonly Entry[]) {
	return `${[header, ...rows.map(key)].join("\n")}\n`;
}
export function parse(text: string) {
	const [first, ...lines] = text
		.trimEnd()
		.replace(/^\uFEFF/, "")
		.split(/\r?\n/);
	if (first !== header || !lines.length || lines.length > 5000) throw Error(`Expected ${header} and 1–5,000 rows.`);
	return lines.map((line, i) => {
		const [date, person, metric, value, detail, ...extra] = line.split(",");
		if (!date || !person || !metric || !value || detail === undefined || extra.length)
			throw Error(`Invalid row ${i + 2}`);
		const r = { date, person, metric, value, detail };
		check(r);
		return r;
	});
}
export function summary(data: readonly Entry[], end: string) {
	if (!validDate(end)) throw Error("Invalid end date");
	const start = new Date(Date.parse(end) - 6 * 86400000).toISOString().slice(0, 10);
	const week = data.filter((r) => r.date >= start && r.date <= end);
	const values = week.filter((r) => r.value !== "X").map((r) => Number(r.value));
	return {
		start,
		end,
		logged: week.length,
		days: new Set(week.map((r) => r.date)).size,
		mean: values.length ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(2) : "—",
		misses: week.length - values.length,
		loggedOnEnd: week.some((r) => r.date === end),
	};
}

import { Button, Input, Stack } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ErrorLine,
	PickRow,
	RowList,
	type ThingViewProps,
	thingPage,
	useAction,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { messages, tracker, view } from "./contract.ts";
import { check, csv, type Entry, key, merge, parse, summary, weight, wordle } from "./model.ts";
export default defineFacet((_host, self) => {
	thingPage(self, tracker, {
		title: messages.message("title"),
		icon: AddIcon,
		views: [{ id: view, title: messages.message("view"), area: "main", component: Screen, read: ["history"] }],
	});
	self.contribute(Translations, messages.translations);
});
function today() {
	const d = new Date();
	return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function series(r: Entry) {
	return JSON.stringify([r.person, r.metric]);
}
function Chart({ data }: { data: Entry[] }) {
	const [cursor, seek] = useState<number>();
	const index = Math.min(cursor ?? data.length - 1, data.length - 1);
	const point = data[index];
	const nums = data.map((r) => (r.value === "X" ? 7 : Number(r.value)));
	const min = Math.min(...nums),
		max = Math.max(...nums);
	const points = nums.map(
		(n, i) =>
			[
				12 + (336 * i) / Math.max(1, nums.length - 1),
				max === min ? 55 : 96 - (82 * (n - min)) / (max - min),
			] as const,
	);
	return (
		<div>
			<svg
				viewBox="0 0 360 110"
				width="100%"
				role="img"
				aria-label={`Last ${data.length} entries in sequence, range ${min} to ${max}`}
			>
				<title>
					History by entry · {min} to {max}
				</title>
				<path d="M12 14H348 M12 55H348 M12 96H348" stroke="currentColor" opacity=".15" />
				<polyline fill="none" stroke="#11998a" strokeWidth="2" points={points.map((p) => p.join(",")).join(" ")} />
				{points.map(([x, y], i) => {
					const r = data[i];
					return (
						r && (
							<circle
								key={key(r)}
								cx={x}
								cy={y}
								r={i === index ? 5 : 3}
								fill={r.value === "X" ? "#d97706" : "#11998a"}
							>
								<title>
									{r.date}: {r.value}
								</title>
							</circle>
						)
					);
				})}
			</svg>
			<input
				style={{ width: "100%", accentColor: "#11998a" }}
				aria-label="Explore history"
				type="range"
				min={0}
				max={data.length - 1}
				value={index}
				aria-valuetext={`${point?.date}: ${point?.value}`}
				onChange={(e) => seek(Number(e.target.value))}
			/>
			<output>
				{point?.date} · {point?.value} {point?.detail}
			</output>
			<div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85em" }}>
				<span>{data[0]?.date}</span>
				<span>{data.length} entries</span>
				<span>{data.at(-1)?.date}</span>
			</div>
		</div>
	);
}
type Props = ThingViewProps<typeof tracker, ["history"]>;
function Screen(props: Props) {
	return <TrackerPanel key={props.thing} {...props} />;
}
function TrackerPanel({ held }: Props) {
	const prefix = useId();
	const all = held.data.history,
		write = held.can.write,
		manage = held.can.manage,
		action = useAction(held);
	const [selected, select] = useState(""),
		[limit, show] = useState(30),
		[draft, edit] = useState<Entry>(),
		[error, fail] = useState(""),
		[batch, preview] = useState<Entry[]>([]),
		[deleting, confirm] = useState<Entry>();
	const choices = new Map(all.map((r) => [series(r), r]));
	const latest = choices.get(selected) ?? all.at(-1);
	const data = all.filter((r) => latest && series(r) === series(latest));
	const week = summary(data, today());
	const visible = data.slice(-limit);
	async function save(row: Entry) {
		if (!write) return;
		try {
			check(row);
		} catch (e) {
			fail(String(e));
			return;
		}
		if (all.some((r) => key(r) === key(row))) {
			fail("Already logged. Change the detail for a separate event.");
			return;
		}
		if ((await action.run((ctx) => write.log(row, ctx))).kind === "done") {
			select(series(row));
			edit(undefined);
			fail("");
		}
	}
	return (
		<section style={{ padding: 16, maxWidth: 660, margin: "0 auto", overflowWrap: "anywhere" }}>
			<Stack gap="small">
				{latest ? (
					<>
						<RowList>
							<PickRow
								label="Series"
								options={[...choices].map(([value, r]) => ({ value, label: `${r.person} · ${r.metric}` }))}
								value={series(latest)}
								onPick={(v) => {
									select(v);
									show(30);
									confirm(undefined);
								}}
							/>
						</RowList>
						<div>
							<strong style={{ fontSize: "1.8em" }}>{latest.value}</strong> {latest.metric} · {latest.date}
						</div>
						<div>
							{week.logged
								? `Last 7 days · ${week.logged} logged · ${week.days}/7 days · mean ${week.mean}`
								: "No entries in the last 7 days"}
							{week.logged > 0 && latest.metric === wordle && ` · ${week.misses} failed`}
							{latest.metric === wordle && data.some((r) => r.value === "X") && " · X shown as 7"}
						</div>
						{data.length > 1 && <Chart key={key(latest)} data={data.slice(-30)} />}
					</>
				) : (
					<strong>No entries yet</strong>
				)}
				{write &&
					(!draft ? (
						<Button
							onClick={() => {
								fail("");
								edit({
									date: today(),
									person: latest?.person ?? "",
									metric: latest?.metric ?? weight,
									value: "",
									detail: "",
								});
							}}
						>
							Log entry
						</Button>
					) : (
						<form
							onSubmit={(e) => {
								e.preventDefault();
								void save(draft);
							}}
						>
							<Stack gap="small">
								{(["person", "metric", "date", "value", "detail"] as const).map((f) => (
									<label key={f} htmlFor={prefix + f}>
										{
											{
												person: "Person",
												metric: "Metric (include unit)",
												date: "Date",
												value: draft.metric === wordle ? "Guesses (1–6 or X)" : "Value",
												detail: draft.metric === wordle ? "Puzzle number and mode" : "Detail (optional)",
											}[f]
										}
										<Input
											id={prefix + f}
											value={draft[f]}
											onChange={(e) => edit({ ...draft, [f]: e.currentTarget.value })}
										/>
									</label>
								))}
								<div>
									<Button type="button" onClick={() => edit({ ...draft, metric: weight })}>
										{weight}
									</Button>{" "}
									<Button type="button" onClick={() => edit({ ...draft, metric: wordle })}>
										Wordle
									</Button>
								</div>
								<Button type="submit" pending={action.pending}>
									Save entry
								</Button>
								<Button
									type="button"
									onClick={() => {
										edit(undefined);
										fail("");
									}}
								>
									Cancel
								</Button>
							</Stack>
						</form>
					))}
				<ErrorLine text={action.error ?? (error || undefined)} />
				<details>
					<summary>CSV · all series ({all.length})</summary>
					<Stack gap="small">
						{all.length > 0 && (
							<Button
								onClick={() => {
									const url = URL.createObjectURL(new Blob([csv(all)], { type: "text/csv" }));
									const a = document.createElement("a");
									a.href = url;
									a.download = "tracker.csv";
									a.click();
									setTimeout(() => URL.revokeObjectURL(url), 5000);
								}}
							>
								Export all entries
							</Button>
						)}
						{manage && (
							<>
								<label>
									Import CSV
									<input
										style={{ maxWidth: "100%" }}
										type="file"
										accept=".csv"
										onChange={async (e) => {
											const file = e.target.files?.[0];
											preview([]);
											fail("");
											if (!file) return;
											try {
												if (file.size > 2000000) throw Error("Use a CSV under 2 MB.");
												const input = parse(await file.text());
												merge(all, input);
												preview(input);
											} catch (e) {
												fail(String(e));
											}
										}}
									/>
								</label>
								{batch.length > 0 && (
									<>
										<span>
											{batch.length} rows · {new Set(batch.map(series)).size} series. Everyone with read
											access will see the imported data. Exact repeats are skipped.
										</span>
										<Button
											pending={action.pending}
											onClick={async () => {
												if (
													(await action.run((ctx) => manage.merge({ entries: batch }, ctx))).kind ===
													"done"
												) {
													select(series(batch[0] as Entry));
													preview([]);
												}
											}}
										>
											Import rows
										</Button>
										<Button onClick={() => preview([])}>Cancel import</Button>
									</>
								)}
							</>
						)}
					</Stack>
				</details>
				{deleting && manage && (
					<div id={`${prefix}-review`} tabIndex={-1}>
						Remove {deleting.person} · {deleting.metric} · {deleting.date} · {deleting.value} {deleting.detail}?{" "}
						<Button
							pending={action.pending}
							onClick={async () => {
								if ((await action.run((ctx) => manage.remove(deleting, ctx))).kind === "done")
									confirm(undefined);
							}}
						>
							Remove entry
						</Button>{" "}
						<Button onClick={() => confirm(undefined)}>Keep</Button>
					</div>
				)}
				{latest && (
					<RowList>
						{visible.reverse().map((r) => (
							<ValueRow
								key={key(r)}
								label={r.date}
								description={r.detail}
								value={r.value}
								{...(manage
									? {
											onChoose: () => {
												confirm(r);
												requestAnimationFrame(() => document.getElementById(`${prefix}-review`)?.focus());
											},
										}
									: {})}
							/>
						))}
					</RowList>
				)}
				{data.length > limit && <Button onClick={() => show(limit + 30)}>Show older entries</Button>}
			</Stack>
		</section>
	);
}

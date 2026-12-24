// SPDX-License-Identifier: MIT
import { useEffect, useState } from "react";
import { Button } from "./ui.tsx";
import css from "./RouteMap.module.css";

type Place = { name: string; lat: number | null; lng: number | null; day: string; note: string; wiki: string };
type Point = [number, number];
// Original, simplified regional sketches. Coordinates are projected independently
// of the illustration; paths below are context, not road navigation.
const regions = [
	{
		name: "Lisbon coast",
		bounds: [-9.57, 38.63, -9.06, 38.86],
		land: "M0 0H600V83L557 106 526 118 505 160 478 179 446 183 407 201 373 193 339 197 310 202 266 200 231 209 193 200 176 212 148 217 123 206 106 194 107 167 86 137 83 104 95 89 102 58 121 34 126 0Z M600 144L577 161 539 171 528 199 492 210 469 207 444 216 449 234 479 250 442 300H600Z",
		green:
			"M89 101L107 74 153 70 184 67 222 83 233 117 208 128 181 114 157 138 142 177 110 183 101 150Z M382 140L424 125 445 146 437 173 402 170Z",
		roads: [
			"M177 211Q219 171 286 178T412 165L495 161",
			"M184 207L195 155 211 104 230 90 272 96 329 121 394 128 447 135 503 161",
			"M277 0L280 54 340 96 416 116 491 160 537 123",
			"M137 0L190 58 207 94",
			"M427 300L472 212 465 176 481 130 501 98 541 83 600 60",
		],
		labels: [
			["ATLANTIC", 78, 254],
			["Amadora", 395, 109],
			["Oeiras", 294, 163],
		],
	},
	{
		name: "San Francisco Bay",
		bounds: [-122.54, 37.735, -122.35, 37.835],
		land: "M0 0H186L190 17 218 25 215 40 251 53 236 58 193 50 168 42 139 44 108 24 60 14Z M85 300L78 224 80 171 66 145 97 132 119 127 143 130 165 113 194 105 195 79 228 92 280 96 310 87 332 86 341 70 376 74 412 76 435 91 467 120 475 144 478 176 470 190 477 207 471 237 449 246 440 300Z M514 72L538 65 553 88 531 102Z M553 0H600V94L570 69 569 37Z",
		green:
			"M80 178L301 191 301 219 80 208Z M148 129L199 81 277 102 273 147 194 137Z M92 143L102 131 156 128 156 143Z M257 253L279 243 296 274 256 292Z",
		roads: [
			"M188 36L196 105 201 125 263 134 291 119 374 126 390 183 374 257 349 300",
			"M463 120L400 181 324 256 307 297",
			"M400 181L480 191 526 98 600 56",
			"M192 130L198 213 187 300",
			"M95 162L294 177 433 142",
			"M89 228L286 242 308 222 365 219",
		],
		labels: [
			["Pacific Ocean", 65, 91],
			["San Francisco", 390, 235],
			["Bay", 527, 49],
			["Sunset", 141, 271],
		],
	},
] as const;
function Backdrop({ region }: { region: (typeof regions)[number] }) {
	return (
		<>
			<path d={region.land} className={css.land} />
			<path d={region.green} className={css.park} />
			{region.roads.map((d) => (
				<path d={d} key={d} className={css.road} />
			))}
			{region.labels.map(([t, x, y]) => (
				<text key={t} x={x} y={y} textAnchor="middle" className={css.town}>
					{t}
				</text>
			))}
		</>
	);
}
function wrap(x: number) {
	return ((((x + 180) % 360) + 360) % 360) - 180;
}
function layout(places: Place[]) {
	const valid = places.filter((p) => p.lat !== null && p.lng !== null);
	const region = valid.length
		? regions.find(({ bounds: [w, s, e, n] }) =>
				valid.every((p) => p.lng! > w + 0.009 && p.lng! < e - 0.009 && p.lat! > s + 0.005 && p.lat! < n - 0.005),
			)
		: undefined;
	const origin = valid[0]?.lng ?? 0;
	const xs = valid.map((p) => wrap(p.lng! - origin)),
		ys = valid.map((p) => p.lat!);
	const midX = (Math.min(...xs) + Math.max(...xs)) / 2,
		midY = (Math.min(...ys) + Math.max(...ys)) / 2;
	const ratio = Math.max(0.01, Math.cos((midY * Math.PI) / 180));
	const scale = valid.length
		? Math.min(
				230 / Math.max(0.000001, (Math.max(...xs) - midX) * ratio),
				95 / Math.max(0.000001, Math.max(...ys) - midY),
			)
		: 1;
	let day = "";
	const stops = places.map((place) => {
		if (place.day) day = place.day;
		const { lng, lat } = place;
		let pt: Point | null = null;
		if (lat !== null && lng !== null) {
			if (region) {
				const [w, s, e, n] = region.bounds;
				pt = [((lng - w) * 600) / (e - w), ((n - lat) * 300) / (n - s)];
			} else pt = [300 + (wrap(lng - origin) - midX) * ratio * scale, 150 - (lat - midY) * scale];
		}
		return { ...place, day, pt };
	});
	return { region, stops, located: valid.length };
}
export function RouteMap({ places, route, tour }: { places: Place[]; route: boolean; tour: boolean }) {
	const [selected, set] = useState(0);
	const [playing, play] = useState(false);
	useEffect(() => {
		if (!playing || !tour) return;
		if (selected >= places.length - 1) {
			play(false);
			return;
		}
		const timer = setTimeout(() => set(selected + 1), 4200);
		return () => clearTimeout(timer);
	}, [playing, tour, selected, places.length]);
	if (!places.length) return <small>No places supplied</small>;
	const { region, stops, located } = layout(places);
	const index = Math.min(selected, stops.length - 1),
		active = stops[index];
	const paths = stops.flatMap(({ pt, day }, i) => {
		const prev = stops[i - 1];
		return route && pt && prev?.pt && prev.day === day ? [`M${prev.pt.join(" ")} L${pt.join(" ")}`] : [];
	});
	const draw = !!region || located > 1;
	const change = (i: number) => {
		play(false);
		set(i);
	};
	return (
		<section className={css.map} aria-label="Places">
			<div className={css.header}>
				<strong>{region?.name ?? (draw ? "Stop locations" : "Places")}</strong>
				<small>
					{stops.length} {stops.length === 1 ? "place" : "places"}
					{located !== stops.length ? ` · ${located} located` : ""}
				</small>
				{tour && stops.length > 1 && (
					<Button
						hierarchy="tertiary"
						onClick={() => {
							if (!playing) set(0);
							play(!playing);
						}}
					>
						{playing ? "End tour" : "Start tour"}
					</Button>
				)}
			</div>
			{draw && (
				<div className={css.viewport} data-geographic={!!region}>
					<svg aria-hidden="true" viewBox="0 0 600 300" preserveAspectRatio="none">
						{region && <Backdrop region={region} />}
						{paths.map((d, i) => (
							<g key={i}>
								<path d={d} className={css.halo} />
								<path d={d} className={css.segment} />
							</g>
						))}
					</svg>
					{stops.map(
						({ pt, name }, i) =>
							pt && (
								<span
									className={css.anchor}
									key={i}
									data-active={i === index}
									// ui-audit: inline — pin position derives from projected coordinates
									style={{ left: `${pt[0] / 6}%`, top: `${pt[1] / 3}%` }}
								>
									<Button
										hierarchy="tertiary"
										className={css.pin}
										aria-pressed={i === index}
										aria-label={`${i + 1}. ${name}`}
										onClick={() => change(i)}
									>
										{i + 1}
									</Button>
									{name.length < 20 &&
										stops.length <= 8 &&
										pt[0] > name.length * 5 &&
										600 - pt[0] > name.length * 5 &&
										!stops.some(
											(other, j) =>
												i !== j &&
												other.pt &&
												Math.abs(other.pt[1] - pt[1]) < 53 &&
												Math.abs(other.pt[0] - pt[0]) < Math.max(55, (other.name.length + name.length) * 5),
										) && (
											<span
												className={css.label}
												data-below={pt[1] < 62 || (region?.name === "Lisbon coast" && pt[1] > 171)}
											>
												{name}
											</span>
										)}
								</span>
							),
					)}
					<small className={css.legend}>
						{region ? "Regional sketch" : "Relative positions"}
						{paths.length ? " · straight lines" : ""}
					</small>
				</div>
			)}
			<div className={css.current} aria-live="polite">
				<div>
					<strong>
						{active.day ? `Day ${active.day} · ` : ""}
						{index + 1}. {active.name}
					</strong>
					{active.note && <div>{active.note}</div>}
					{!active.pt && <small>Coordinates not supplied</small>}
				</div>
				{stops.length > 1 && (
					<div className={css.nav}>
						<Button hierarchy="tertiary" disabled={!index} aria-label="Previous stop" onClick={() => change(index - 1)}>
							Previous
						</Button>
						<Button
							hierarchy="tertiary"
							disabled={index === stops.length - 1}
							aria-label="Next stop"
							onClick={() => change(index + 1)}
						>
							Next
						</Button>
					</div>
				)}
			</div>
			<details className={css.directory}>
				<summary>{stops.length > 1 ? "All stops" : "Location details"}</summary>
				{stops.map((stop, i) => (
					<div className={css.stop} key={i}>
						<Button hierarchy="tertiary" aria-pressed={index === i} onClick={() => change(i)}>
							{i + 1}. {stop.name}
						</Button>
						{stop.wiki && <small>Wikipedia: {stop.wiki}</small>}
						{stop.pt && (
							<small>
								{stop.lat}, {stop.lng}
							</small>
						)}
						{stop.pt && (
							<a
								target="_blank"
								rel="noopener noreferrer"
								href={`https://www.openstreetmap.org/?mlat=${stop.lat}&mlon=${stop.lng}#map=15/${stop.lat}/${stop.lng}`}
							>
								Open in OpenStreetMap ↗
							</a>
						)}
					</div>
				))}
			</details>
		</section>
	);
}

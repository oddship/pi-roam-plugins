// SPDX-License-Identifier: MIT
import { DescriptionIcon } from "@earendil-works/pi-roam/v1/web";
import { landscape } from "./landscape.ts";
import { useLayoutEffect, type ReactNode, useEffect, useRef, useState } from "react";
import type { ExtraProps } from "./extra.ts";
import type { UiNode, Value } from "./core/types.ts";
import { Button, CopyButton, Input, Stack } from "./ui.tsx";
import css from "./Media.module.css";
import { RouteMap } from "./RouteMap.tsx";

type Props = UiNode["props"];
function text(v: unknown) {
	return typeof v === "string" ? v.slice(0, 4096) : typeof v === "boolean" || typeof v === "number" ? String(v) : "";
}
function record(v: unknown): Props {
	return v && typeof v === "object" && !Array.isArray(v) ? (v as Props) : {};
}
function list(v: unknown): readonly Value[] {
	if (!Array.isArray(v) || v.length > 64) throw Error("Expected up to 64 media items");
	return v;
}
function Reference({ label, value }: { label: string; value: string }) {
	return (
		<div className={css.line}>
			<bdi>{value}</bdi>
			<CopyButton density="compact" aria-label={`Copy ${label}`} value={value} />
		</div>
	);
}

// Only inspect bytes selected through the browser. Never interpret a DSL path as a resource.
function dimensions(w: number, h: number) {
	if (!w || !h || w > 4096 || h > 4096 || w * h > 8_000_000) throw Error();
}
function rasterType(buffer: ArrayBuffer) {
	const v = new DataView(buffer);
	if (
		v.getUint32(0) === 0x89504e47 &&
		v.getUint32(4) === 0x0d0a1a0a &&
		v.getUint32(8) === 13 &&
		v.getUint32(12) === 0x49484452
	) {
		dimensions(v.getUint32(16), v.getUint32(20));
		let pos = 33;
		for (let n = 0; n < 4096; n++) {
			const size = v.getUint32(pos),
				tag = v.getUint32(pos + 4);
			pos += 12 + size;
			if (pos > v.byteLength || tag === 0x6163544c || tag === 0x6663544c || tag === 0x66644154 || tag === 0x49484452)
				throw Error();
			if (tag === 0x49454e44 && pos === v.byteLength) return "image/png";
		}
	} else if (v.getUint16(0) === 0xffd8) {
		let pos = 2,
			frame = false;
		for (let n = 0; n < 512; n++) {
			if (v.getUint8(pos++) !== 255) throw Error();
			const marker = v.getUint8(pos++),
				size = v.getUint16(pos);
			if (size < 2 || pos + size > v.byteLength) throw Error();
			if (marker === 0xda && frame) return "image/jpeg";
			if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
				if (frame || size < 11) throw Error();
				dimensions(v.getUint16(pos + 5), v.getUint16(pos + 3));
				frame = true;
			} else if (!((marker >= 0xe0 && marker <= 0xef) || [0xfe, 0xdb, 0xc4, 0xdd].includes(marker))) throw Error();
			pos += size;
		}
	}
	throw Error();
}
let decoding = false;
export async function pixels(file: File) {
	if (decoding || file.size > 4 * 1024 * 1024) throw Error();
	decoding = true;
	try {
		const buffer = await file.arrayBuffer();
		const bitmap = await createImageBitmap(new Blob([buffer], { type: rasterType(buffer) }));
		try {
			const { width, height } = bitmap;
			dimensions(width, height);
			const scale = Math.min(1, 1024 / Math.max(width, height));
			const canvas = document.createElement("canvas");
			canvas.width = Math.max(1, Math.round(width * scale));
			canvas.height = Math.max(1, Math.round(height * scale));
			const ctx = canvas.getContext("2d");
			if (!ctx) throw Error();
			ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
			return ctx.getImageData(0, 0, canvas.width, canvas.height);
		} finally {
			bitmap.close();
		}
	} finally {
		decoding = false;
	}
}
function Raster({ data, alt }: { data: ImageData; alt: string }) {
	const ref = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		ref.current?.getContext("2d")?.putImageData(data, 0, 0);
	}, [data]);
	return (
		<canvas
			className={css.raster}
			width={data.width}
			height={data.height}
			ref={ref}
			role="img"
			aria-label={alt || "Selected image"}
		/>
	);
}
async function plain(file: File) {
	if (file.size > 128 * 1024) throw Error();
	const content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
	if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(content)) throw Error();
	const lines = content.split(/\r\n?|\n/);
	if (lines.length > 4000) throw Error();
	return lines;
}
function Lines({ lines, line }: { lines: string[]; line: number }) {
	const target = useRef<HTMLElement>(null);
	const box = useRef<HTMLPreElement>(null);
	const valid = line >= 1 && line <= lines.length;
	useEffect(() => {
		const pre = box.current,
			mark = target.current;
		if (pre && mark) {
			pre.scrollTop = mark.offsetTop - pre.clientHeight / 2;
			mark.focus({ preventScroll: true });
		}
	}, [lines, line]);
	return (
		<>
			{line > 0 && !valid && (
				<small>
					Line {line} unavailable · {lines.length} lines
				</small>
			)}
			<pre ref={box} tabIndex={0} className={css.code}>
				{valid ? (
					<>
						{lines.slice(0, line - 1).join("\n")}
						{line > 1 ? "\n" : ""}
						<mark ref={target} tabIndex={-1} aria-label={`Line ${line}: ${lines[line - 1]}`}>
							{lines[line - 1] || " "}
						</mark>
						{"\n"}
						{lines.slice(line).join("\n")}
					</>
				) : (
					lines.join("\n")
				)}
			</pre>
		</>
	);
}
// Bound retained previews across mounted cards, including hidden gallery slides.
const occupied = new Set<symbol>();
export function Local({ line, children }: { line?: number; children?: (data: ImageData | null) => ReactNode }) {
	const [data, setData] = useState<{ name: string; value: string[] | ImageData } | null>(null);
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);
	const slot = useRef(Symbol());
	useEffect(() => {
		const id = slot.current;
		return () => {
			occupied.delete(id);
		};
	}, []);
	function clear() {
		occupied.delete(slot.current);
		setData(null);
		setMessage("");
	}
	async function choose(file: File) {
		if (busy) return;
		clear();
		if (occupied.size >= 12) {
			setMessage("Remove another local preview first (12 maximum).");
			return;
		}
		const id = slot.current;
		occupied.add(id);
		setBusy(true);
		try {
			const value = line === undefined ? await pixels(file) : await plain(file);
			if (occupied.has(id)) setData({ name: file.name, value });
		} catch {
			occupied.delete(id);
			setMessage("Cannot preview. Check the limits and format or retry after other images finish.");
		} finally {
			setBusy(false);
		}
	}
	return (
		<Stack align="stretch">
			<small>Choose one file for this reference. Memory only · no upload or automatic access.</small>
			<label>
				{line === undefined ? "Still PNG or JPEG · ≤4 MiB, 4096 per side, 8 MP" : "UTF-8 text · ≤128 KiB, 4,000 lines"}
				{/* ui-audit: control — browser file selection requires a native file input */}
				<input
					type="file"
					disabled={busy}
					accept={line === undefined ? "image/png,image/jpeg" : undefined}
					onChange={(e) => {
						const file = e.currentTarget.files?.[0];
						e.currentTarget.value = "";
						if (file) void choose(file);
					}}
				/>
			</label>
			{busy && <small role="status">Reading locally…</small>}
			{message && <small role="alert">{message}</small>}
			{data && (
				<div className={css.line}>
					<bdi>{data.name}</bdi>
					<Button onClick={clear}>Remove preview</Button>
				</div>
			)}
			{data && Array.isArray(data.value) ? (
				<Lines lines={data.value} line={line ?? 0} />
			) : (
				children?.(data && !Array.isArray(data.value) ? data.value : null)
			)}
		</Stack>
	);
}

// Closed illustration library. No markup, colors, resource IDs or paths from DSL input.
const art = [
	["harbor", "sailboat boat sea ocean sun coast water"],
	["peaks", "mountain summit alpine snow ridge sun"],
	["grove", "pine trees forest woodland trail"],
	["dusk", "sunset sun hills valley evening"],
	["dawn", "sunrise sun mountain alpine lake peaks"],
] as const;
function lookup(query: string) {
	const words = query.toLowerCase().trim().split(/\s+/).slice(0, 10);
	if (!query.trim()) return art;
	return art.filter(([id, tags]) => words.every((w) => w && `${id} ${tags}`.includes(w)));
}
function illustration(p: Props) {
	const src = text(p.src);
	return src ? art.find(([id]) => src === `art:${id}`)?.[0] : lookup(text(p.query))[0]?.[0];
}
export function Picture({ id, alt, aspect }: { id: string; alt: string; aspect?: string }) {
	const ref = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const scene = landscape(id);
		if (scene) ref.current?.getContext("2d")?.putImageData(scene, 0, 0);
	}, [id]);
	return (
		<canvas
			ref={ref}
			className={css.picture}
			data-aspect={aspect}
			role="img"
			aria-label={alt || id}
			width={900}
			height={540}
		/>
	);
}
const titles: Record<string, string> = {
	harbor: "Quiet harbor",
	peaks: "Alpine lake",
	dusk: "Evening light",
	grove: "Pine forest",
	dawn: "First light",
};
function Preview({ p }: { p: Props }) {
	const [large, setLarge] = useState(false);
	const id = illustration(p);
	const ref = text(p.src) || text(p.query);
	if (!id)
		return (
			<Stack align="stretch">
				<small>{p.src ? "Image reference · not fetched" : "No local illustration · web search disabled"}</small>
				{text(p.alt)}
				<Reference label="reference" value={ref} />
				{p.src ? (
					<Local key={ref}>{(data) => data && <Raster data={data} alt={text(p.alt) || text(p.caption)} />}</Local>
				) : null}
			</Stack>
		);
	return (
		<div data-large={large} className={css.preview}>
			<Picture id={id} alt={text(p.alt) || text(p.caption)} aspect={text(p.aspect)} />
			<Button hierarchy="tertiary" onClick={() => setLarge(!large)}>
				{large ? "Fit" : "Enlarge"}
			</Button>
		</div>
	);
}
function Search({ p }: { p: Props }) {
	const [query, set] = useState(text(p.query));
	const [focused, focus] = useState("");
	const matches = lookup(query);
	return (
		<Stack align="stretch">
			<div className={css.line}>
				<strong>Local illustrations</strong>
				<small>
					{matches.length} of {art.length}
				</small>
			</div>
			<Input
				aria-label="Find local illustrations"
				value={query}
				placeholder="Search illustrations"
				autoComplete="off"
				maxLength={256}
				onValueChange={(v) => {
					set(v);
					focus("");
				}}
			/>
			{matches.length ? (
				<div className={css.results}>
					{matches
						.filter(([id]) => !focused || focused === id)
						.map(([id]) => (
							<div key={id}>
								<Picture
									id={id}
									aspect={focused ? "wide" : text(p.aspect)}
									alt={query === p.query && p.alt ? text(p.alt) : titles[id]}
								/>
								<div className={css.line}>
									<small>{titles[id]}</small>
									<Button hierarchy="tertiary" onClick={() => focus(focused ? "" : id)}>
										{focused ? "Back" : "View"}
									</Button>
								</div>
							</div>
						))}
				</div>
			) : (
				<small>No local matches. Try mountain, forest or sunset.</small>
			)}
		</Stack>
	);
}
function Pager({ i, n, set }: { i: number; n: number; set: (i: number) => void }) {
	return (
		<div className={css.line}>
			<Button disabled={!i} onClick={() => set(i - 1)}>
				Previous
			</Button>
			<span aria-live="polite">
				{i + 1} / {n}
			</span>
			<Button disabled={i + 1 >= n} onClick={() => set(i + 1)}>
				Next
			</Button>
		</div>
	);
}
function Slides({ node, render }: Pick<ExtraProps, "node" | "render">) {
	const p = node.props;
	const gallery = node.type === "Gallery";
	const items = list(gallery ? p.images : p.children);
	const [index, set] = useState(0);
	const [expanded, expand] = useState(false);
	const touch = useRef<number | null>(null);
	const nav = useRef<HTMLDivElement>(null),
		restore = useRef(false);
	useLayoutEffect(() => {
		if (restore.current) nav.current?.querySelectorAll("button")[expanded ? 0 : index]?.focus();
		restore.current = false;
	}, [expanded, index]);
	if (!items.length) return <small>No items</small>;
	const i = Math.min(index, items.length - 1);
	const images = gallery ? items.map((v) => (typeof v === "string" ? ({ src: v } as Props) : record(v))) : [];

	return (
		<Stack align="stretch">
			{gallery && (
				<div ref={nav}>
					{!expanded && (
						<div
							className={css.thumbs}
							data-cols={Number.isInteger(p.columns) ? Math.min(6, Math.max(1, Number(p.columns))) : 0}
						>
							{images.map((image, j) => {
								const id = illustration(image);
								const label =
									text(image.caption) ||
									text(image.alt) ||
									(id && titles[id]) ||
									text(image.query) ||
									text(image.src) ||
									`Image ${j + 1}`;
								return (
									<div key={j}>
										{id && <Picture id={id} alt={label} />}
										<Button
											hierarchy="tertiary"
											aria-label={`View ${j + 1}: ${label}`}
											onClick={() => {
												set(j);
												restore.current = true;
												expand(true);
											}}
										>
											{label.slice(0, 80)}
										</Button>
									</div>
								);
							})}
						</div>
					)}
					{gallery && expanded && (
						<Button
							hierarchy="tertiary"
							onClick={() => {
								restore.current = true;
								expand(false);
							}}
						>
							Back to gallery
						</Button>
					)}
				</div>
			)}
			<div
				hidden={gallery && !expanded}
				onTouchStart={(e) => {
					touch.current =
						e.touches.length === 1 && !(e.target as Element).closest("input,textarea,button,[role=slider]")
							? (e.touches[0]?.clientX ?? null)
							: null;
				}}
				onTouchEnd={(e) => {
					const end = e.changedTouches[0]?.clientX;
					if (end !== undefined && touch.current !== null && Math.abs(end - touch.current) > 65)
						set(Math.max(0, Math.min(items.length - 1, i + Math.sign(touch.current - end))));
					touch.current = null;
				}}
			>
				{gallery
					? images.map((image, j) => (
							<div hidden={i !== j} key={j}>
								{illustration(image) ? (
									expanded &&
									i === j && <Picture id={illustration(image)!} alt={text(image.alt) || text(image.caption)} />
								) : (
									<Preview p={image} />
								)}
								{text(image.caption)}
							</div>
						))
					: render([items[i] as UiNode])}
			</div>
			{gallery ? (
				expanded && <Pager i={i} n={items.length} set={set} />
			) : (
				<div className={css.slideNav}>
					<Pager i={i} n={items.length} set={set} />
				</div>
			)}
		</Stack>
	);
}
function within(v: unknown, min: number, max: number): v is number {
	return typeof v === "number" && v >= min && v <= max;
}
function Hotspots({ p }: { p: Props }) {
	const [selected, set] = useState(0);
	const data = list(p.points).map(record);
	if (!data.length) return <small>No points</small>;
	const i = Math.min(selected, data.length - 1),
		active = data[i];
	const id = illustration({ src: text(p.image) });
	const plot = (raster: ImageData | null) =>
		raster || id ? (
			<div className={css.plot} data-local={!!raster}>
				{raster && <Raster data={raster} alt="Selected hotspot background" />}
				{id && <Picture id={id} alt={id} />}
				{data.map(
					({ x, y, title }, j) =>
						within(x, 0, 100) &&
						within(y, 0, 100) && (
							<span
								className={css.pin}
								key={j}
								data-active={i === j}
								// ui-audit: inline — pins require per-point coordinates in the image frame
								style={{ left: `${x}%`, top: `${y}%` }}
							>
								<Button
									aria-label={`${j + 1}. ${text(title) || `Point ${j + 1}`}`}
									aria-pressed={i === j}
									hierarchy={i === j ? "primary" : "tertiary"}
									onClick={() => set(j)}
								>
									{j + 1}
								</Button>
							</span>
						),
				)}
			</div>
		) : null;
	return (
		<Stack align="stretch">
			{!id && <Reference label="image reference" value={text(p.image)} />}
			{!id ? <Local key={text(p.image)}>{plot}</Local> : plot(null)}
			<div className={css.pointDetail} aria-live="polite">
				<div className={css.line}>
					<strong>
						{i + 1}. {text(active.title) || `Point ${i + 1}`}
					</strong>
					<small>
						{within(active.x, 0, 100) && within(active.y, 0, 100)
							? `${active.x}%, ${active.y}%`
							: "Coordinates unavailable"}
					</small>
				</div>
				{text(active.text)}
			</div>
			<div className={css.slideNav}>
				<Pager i={i} n={data.length} set={set} />
			</div>
		</Stack>
	);
}
function Sources({ p }: { p: Props }) {
	const refs = list(p.links);
	if (!refs.length) return <small>No sources</small>;
	return (
		<ol aria-label="Sources" className={css.sources}>
			{refs.map((item, i) => {
				const ref = record(item);
				const url = typeof item === "string" ? text(item) : text(ref.url);
				return (
					<li key={i}>
						<span className={css.ordinal}>[{i + 1}]</span>
						<div>
							{text(ref.title) && <strong>{text(ref.title)}</strong>}
							<bdi>{url}</bdi>
							{text(ref.note) && <small>{text(ref.note)}</small>}
						</div>
						<CopyButton density="compact" aria-label={`Copy source ${i + 1}`} value={url} />
					</li>
				);
			})}
		</ol>
	);
}
export function Media({ node, render }: ExtraProps) {
	const p = node.props;
	switch (node.type) {
		case "File": {
			const path = text(p.path);
			const line = Number.isSafeInteger(p.line) && Number(p.line) > 0 ? `:${text(p.line)}` : "";
			return (
				<details className={css.reference}>
					<summary>
						<span className={css.fileLabel}>
							<DescriptionIcon aria-hidden="true" />
							<code>
								<bdi>{path}</bdi>
								{line && <span>{line}</span>}
							</code>
						</span>
					</summary>
					<Reference label="file location" value={path + line} />
					<Local key={path} line={line ? Number(p.line) : 0} />
				</details>
			);
		}
		case "Image":
			return <Preview p={p} />;
		case "ImageSearch":
			return <Search key={text(p.query)} p={p} />;
		case "Gallery":
		case "Carousel":
			return <Slides node={node} render={render} />;
		case "Hotspots":
			return <Hotspots p={p} />;
		case "Map":
			return (
				<RouteMap
					places={list(p.places).map((item, i) => {
						const r = record(item);
						return {
							name: text(r.name) || text(item) || `Stop ${i + 1}`,
							day: text(r.day),
							note: text(r.note),
							wiki: text(r.wiki),
							lat: within(r.lat, -90, 90) ? r.lat : null,
							lng: within(r.lng, -180, 180) ? r.lng : null,
						};
					})}
					route={p.route === true}
					tour={p.tour === true}
				/>
			);
		case "Sources":
			return <Sources p={p} />;
		case "Entity": {
			const artId = text(p.image) && illustration({ src: text(p.image) });
			const facts = Object.entries(record(p.facts)).slice(0, 64);
			const summary = (
				<span className={css.entity}>
					{artId && <Picture id={artId} alt={text(p.name)} />}
					<span>
						<strong>{text(p.name)}</strong> <small>{text(p.kind)}</small>
						{facts.length > 0 && (
							<small className={css.facts}>
								{facts
									.slice(0, 3)
									.map(([key, v]) => `${key}: ${text(v)}`)
									.join(" · ")}
							</small>
						)}
					</span>
				</span>
			);
			if (!text(p.image) && !facts.length && !text(p.note) && !text(p.url)) return summary;
			return (
				<details className={css.reference}>
					<summary>{summary}</summary>
					<Stack align="stretch">
						{text(p.image) && <Preview p={{ src: text(p.image), alt: text(p.name) }} />}
						{facts.map(([key, v]) => (
							<div className={css.line} key={key}>
								<strong>{key}</strong>
								{text(v)}
							</div>
						))}
						{text(p.note)}
						{text(p.url) && <Reference label="entity address" value={text(p.url)} />}
					</Stack>
				</details>
			);
		}
		default:
			return null;
	}
}

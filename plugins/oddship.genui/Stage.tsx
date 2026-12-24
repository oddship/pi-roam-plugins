// SPDX-License-Identifier: MIT
import { useMemo, useState } from "react";
import { readScene, type SceneObject, type Vec3 } from "./core/scene.ts";
import type { ExtraProps } from "./extra.ts";
import { Graphics } from "./Graphics.tsx";
import { ModelInput } from "./Model.tsx";

type Mesh = Extract<SceneObject, { shape: "mesh" }>;
type Model = Extract<SceneObject, { shape: "model" }>;
function transform(mesh: Mesh, model: Model): Mesh {
	const [a, b, c] = model.rotate.map((v) => (v * Math.PI) / 180);
	const { cos, sin } = Math;
	const lo = [Infinity, Infinity, Infinity],
		hi = [-Infinity, -Infinity, -Infinity];
	for (const point of mesh.vertices)
		for (let i = 0; i < 3; i++) {
			lo[i] = Math.min(lo[i], point[i]);
			hi[i] = Math.max(hi[i], point[i]);
		}
	const extent = Math.max(...hi.map((n, i) => n - lo[i])) || 1;
	const scale = model.scale * (model.fit === null ? 1 : model.fit / extent);
	const vertices = mesh.vertices.map((point): Vec3 => {
		let [x, y, z] = point.map((v, i) => (v - (model.fit === null ? 0 : (lo[i] + hi[i]) / 2)) * scale);
		[y, z] = [cos(a) * y - sin(a) * z, sin(a) * y + cos(a) * z];
		[x, z] = [cos(b) * x + sin(b) * z, cos(b) * z - sin(b) * x];
		return [model.at[0] + cos(c) * x - sin(c) * y, model.at[1] + sin(c) * x + cos(c) * y, model.at[2] + z];
	});
	return { ...mesh, vertices, material: { ...mesh.material, ...model.material } };
}

// A reference is only a label. Loading one file never grants access to siblings.
export function Stage(props: ExtraProps) {
	const source = props.node.props.objects;
	const objects = useMemo(() => readScene(source, 0).objects, [source]);
	const paths = [...new Set(objects.flatMap((o) => (o.shape === "model" ? [o.src] : [])))].slice(0, 4);
	const env = objects.find((o) => o.shape === "environment");
	const [light, change] = useState<Lighting>();
	const [models, set] = useState(new Map<string, Mesh>());
	const resolve = useMemo(
		() => (objects: SceneObject[]) => {
			let vertices = 0,
				triangles = 0;
			return objects.map((o) => {
				if (o.shape !== "model") return o;
				const mesh = models.get(o.src);
				if (!mesh) return o;
				vertices += mesh.vertices.length;
				triangles += mesh.faces.length;
				if (vertices > 40000 || triangles > 10500) throw Error("Use fewer model instances or a lower-detail mesh.");
				return transform(mesh, o);
			});
		},
		[models],
	);
	return (
		<>
			<Graphics {...props} resolveModels={resolve} light={light?.path === env?.src ? light : undefined} />
			{paths.map((path) => (
				<ModelInput
					key={path}
					path={path}
					onLoad={(mesh) =>
						set((old) => {
							const next = new Map([...old].filter(([key]) => paths.includes(key)));
							if (mesh) next.set(path, mesh);
							else next.delete(path);
							return next;
						})
					}
				/>
			))}
			{env && <EnvironmentInput key={env.src} path={env.src} change={change} />}
		</>
	);
}

// Decode a bounded Radiance environment as a luminance map for highlights.
// This is a lighting approximation, not a full physically based material model.
export type Lighting = { path: string; sample: (x: number, y: number, z: number) => number };
function radiance(bytes: Uint8Array, path: string): Lighting {
	const prefix = new TextDecoder("ascii").decode(bytes.subarray(0, 2048));
	const m =
		/^#\?(?:RADIANCE|RGBE)\r?\n[\x09\x0a\x0d\x20-\x7e]*?FORMAT=32-bit_rle_rgbe\r?\n\r?\n-Y (\d+) \+X (\d+)\r?\n/.exec(
			prefix,
		);
	if (!m) throw Error();
	const h = Number(m[1]),
		w = Number(m[2]);
	if (!h || !w || w > 2048 || h > 1024) throw Error();
	let i = m[0].length;
	const light = new Float32Array(h * w),
		row = new Uint8Array(w * 4);
	const take = () => {
		if (i >= bytes.length) throw Error();
		return bytes[i++];
	};
	for (let y = 0; y < h; y++) {
		if (w >= 8 && bytes[i] === 2 && bytes[i + 1] === 2 && bytes[i + 2] < 128) {
			i += 2;
			if (take() * 256 + take() !== w) throw Error();
			for (let channel = 0; channel < 4; channel++) {
				let x = 0;
				while (x < w) {
					const n = take(),
						run = n > 128 ? n - 128 : n;
					if (!run || x + run > w) throw Error();
					const v = n > 128 ? take() : 0;
					for (let j = 0; j < run; j++) row[4 * x++ + channel] = n > 128 ? v : take();
				}
			}
		} else {
			if (i + row.length > bytes.length) throw Error();
			row.set(bytes.subarray(i, i + row.length));
			i += row.length;
		}
		for (let x = 0; x < w; x++) {
			const j = 4 * x;
			const lum = (0.213 * row[j] + 0.715 * row[j + 1] + 0.072 * row[j + 2]) * 2 ** (row[j + 3] - 136);
			light[y * w + x] = lum / (1 + lum);
		}
	}
	return {
		path,
		sample(x, y, z) {
			const u = (Math.atan2(z, x) / (2 * Math.PI) + 0.5) % 1;
			const v = Math.acos(Math.min(1, Math.max(-1, y))) / Math.PI;
			return light[Math.min(h - 1, Math.floor(v * h)) * w + Math.floor(u * w)];
		},
	};
}
function EnvironmentInput({ path, change }: { path: string; change: (light?: Lighting) => void }) {
	const [status, report] = useState("");
	const [busy, working] = useState(false);
	async function load(file: File) {
		working(true);
		change();
		try {
			if (file.size > 10 * 1024 * 1024) throw Error();
			change(radiance(new Uint8Array(await file.arrayBuffer()), path));
			report(`Local lighting: ${file.name}`);
		} catch {
			report("Expected a Radiance RGBE environment up to 2048 × 1024 and 10 MiB.");
		} finally {
			working(false);
		}
	}
	return (
		<label>
			Local HDR lighting for <bdi>{path}</bdi> · memory only
			{/* ui-audit: control — browser file selection requires a native file input */}
			<input
				type="file"
				accept=".hdr"
				disabled={busy}
				onChange={(e) => {
					const f = e.currentTarget.files?.[0];
					e.currentTarget.value = "";
					if (f) void load(f);
				}}
			/>
			<small>{status}</small>
		</label>
	);
}

// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from "react";
import type { SceneObject } from "./core/scene.ts";
import { Button, Stack } from "./ui.tsx";

type Mesh = Extract<SceneObject, { shape: "mesh" }>;
const maxBytes = 4 * 1024 * 1024;
const maxVertices = 20_000;
const maxFaces = 12_000;

function check(ok: unknown): asserts ok {
	if (!ok) throw new Error("Invalid or unsupported GLB");
}
function record(value: unknown) {
	check(value && typeof value === "object" && !Array.isArray(value));
	return value as Record<string, unknown>;
}
function list(value: unknown): unknown[] {
	check(Array.isArray(value) && value.length > 0 && value.length <= 1024);
	return value;
}
function uint(value: unknown): number {
	check(typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= maxBytes);
	return value;
}

// Read only mesh-local geometry. Never resolve URIs, decode images, run extensions or follow a scene graph.
function parseGlb(data: ArrayBuffer): Mesh {
	const view = new DataView(data);
	const word = (offset: number) => view.getUint32(offset, true);
	check(data.byteLength >= 32 && data.byteLength <= maxBytes);
	check(word(0) === 0x46546c67 && word(4) === 2 && word(8) === data.byteLength);
	const jsonLength = word(12),
		bin = 28 + jsonLength;
	check(word(16) === 0x4e4f534a && jsonLength <= 256 * 1024 && jsonLength % 4 === 0 && bin <= data.byteLength);
	const size = word(bin - 8);
	check(word(bin - 4) === 0x004e4942 && size % 4 === 0 && bin + size === data.byteLength);
	const doc = record(
		JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(data, 20, jsonLength))),
	);
	check(record(doc.asset).version === "2.0" && doc.extensionsRequired === undefined);
	const buffers = list(doc.buffers),
		buffer = record(buffers[0]);
	check(buffers.length === 1 && buffer.uri === undefined);
	const length = uint(buffer.byteLength);
	check(length <= size && size - length < 4);
	if (doc.images !== undefined) {
		for (const image of list(doc.images)) check(record(image).uri === undefined);
	}
	const accessors = list(doc.accessors),
		views = list(doc.bufferViews);
	function accessor(id: unknown, position: boolean) {
		const a = record(accessors[uint(id)]),
			v = record(views[uint(a.bufferView)]);
		check(a.sparse === undefined && !a.normalized && v.buffer === 0 && v.extensions === undefined);
		const type = a.componentType;
		if (position) check(type === 5126 && a.type === "VEC3");
		else check((type === 5121 || type === 5123 || type === 5125) && a.type === "SCALAR" && v.byteStride === undefined);
		const width = type === 5121 ? 1 : type === 5123 ? 2 : 4;
		const bytes = position ? 12 : width;
		const stride = v.byteStride === undefined ? bytes : uint(v.byteStride);
		const start = uint(v.byteOffset ?? 0),
			limit = uint(v.byteLength),
			offset = uint(a.byteOffset ?? 0),
			count = uint(a.count);
		check(count > 0 && stride >= bytes && stride <= 252 && stride % width === 0);
		check(start % width === 0 && offset % width === 0 && start + limit <= length);
		check(offset + (count - 1) * stride + bytes <= limit);
		return { at: (i: number) => bin + start + offset + i * stride, count, width };
	}
	const meshes = list(doc.meshes);
	check(meshes.length === 1);
	const vertices: Mesh["vertices"] = [],
		faces: Mesh["faces"] = [];
	let color = "chart1",
		roughness = 0.55,
		metal = 0;
	for (const raw of list(record(meshes[0]).primitives)) {
		const p = record(raw);
		if (!vertices.length && p.material !== undefined) {
			const pbr = record(record(list(doc.materials)[uint(p.material)]).pbrMetallicRoughness ?? {});
			const unit = (x: unknown) => {
				check(typeof x === "number" && x >= 0 && x <= 1);
				return x;
			};
			if (pbr.baseColorFactor !== undefined) {
				const factors = list(pbr.baseColorFactor);
				check(factors.length === 4);
				color =
					"#" +
					factors
						.slice(0, 3)
						.map((v) =>
							Math.round(255 * Math.pow(unit(v), 1 / 2.2))
								.toString(16)
								.padStart(2, "0"),
						)
						.join("");
			}
			roughness = unit(pbr.roughnessFactor ?? 0.55);
			metal = unit(pbr.metallicFactor ?? 0);
		}
		check((p.mode === undefined || p.mode === 4) && p.extensions === undefined && p.targets === undefined);
		const points = accessor(record(p.attributes).POSITION, true),
			indices = accessor(p.indices, false);
		const base = vertices.length;
		check(points.count >= 3 && base + points.count <= maxVertices);
		check(indices.count % 3 === 0 && faces.length + indices.count / 3 <= maxFaces);
		for (let i = 0; i < points.count; i++) {
			const pos = points.at(i);
			const xyz = [view.getFloat32(pos, true), view.getFloat32(pos + 4, true), view.getFloat32(pos + 8, true)] as const;
			check(xyz.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e7));
			vertices.push(xyz);
		}
		const index = (i: number) => {
			const pos = indices.at(i);
			const n = indices.width === 1 ? view.getUint8(pos) : indices.width === 2 ? view.getUint16(pos, true) : word(pos);
			check(n < points.count);
			return base + n;
		};
		for (let i = 0; i < indices.count; i += 3) faces.push([index(i), index(i + 1), index(i + 2)]);
	}
	return {
		shape: "mesh",
		vertices,
		faces,
		uvs: null,
		material: {
			color,
			roughness,
			metal,
			glow: 0,
			glass: false,
			ior: 1.5,
			dispersion: 0,
			texture: null,
		},
	};
}

export function ModelInput({ path, onLoad }: { path: string; onLoad: (mesh: Mesh | null) => void }) {
	const [busy, setBusy] = useState(false);
	const [loaded, setLoaded] = useState("");
	const [error, setError] = useState(false);
	const request = useRef(0);
	useEffect(() => {
		setBusy(false);
		setError(false);
		setLoaded("");
		return () => {
			request.current++;
		};
	}, [path]);
	async function choose(file: File) {
		const id = ++request.current;
		setBusy(true);
		setError(false);
		let mesh: Mesh;
		try {
			check(file.size <= maxBytes && file.size >= 32);
			const data = await file.arrayBuffer();
			if (request.current !== id) return;
			mesh = parseGlb(data);
		} catch {
			if (request.current === id) setError(true);
			return;
		} finally {
			if (request.current === id) setBusy(false);
		}
		setLoaded(`${file.name} · ${mesh.vertices.length} vertices · ${mesh.faces.length} triangles`);
		onLoad(mesh);
	}
	return (
		<Stack align="stretch">
			<label>
				Local model for <bdi>{path}</bdi>
				{/* ui-audit: control — browser file selection requires a native file input */}
				<input
					type="file"
					accept=".glb,model/gltf-binary"
					disabled={busy}
					onChange={(event) => {
						const file = event.currentTarget.files?.[0];
						event.currentTarget.value = "";
						if (file) void choose(file);
					}}
				/>
			</label>
			<small>
				Self-contained GLB 2.0 · ≤4 MiB · one mesh, up to 20,000 vertices and 12,000 indexed triangles. Geometry and
				first base material, in mesh coordinates. No upload.
			</small>
			{busy && <small role="status">Reading locally…</small>}
			{error && <small role="alert">Could not read this model. Check the format and size limits.</small>}
			{loaded && (
				<>
					<bdi>{loaded}</bdi>
					<Button
						disabled={busy}
						onClick={() => {
							setLoaded("");
							setError(false);
							onLoad(null);
						}}
					>
						Remove model
					</Button>
				</>
			)}
		</Stack>
	);
}

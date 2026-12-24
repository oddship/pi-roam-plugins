// SPDX-License-Identifier: MIT
import type { Lighting } from "./Stage.tsx";
import { useEffect, useRef, useState } from "react";
import { readCamera, readScene, type Vec3, type SceneObject, type Material } from "./core/scene.ts";
import { isFunctionValue, type UiNode } from "./core/types.ts";
import type { ExtraProps } from "./extra.ts";
import { Button } from "./ui.tsx";
import css from "./Graphics.module.css";

type Props = UiNode["props"];
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const num = (x: unknown, d = 0) => (typeof x === "number" && Number.isFinite(x) ? x : d);
const fail = (s: string): never => {
	throw new Error(s);
};
type View = { yaw: number; pitch: number; zoom: number; t: number; dt: number; frame: number; mouse: number[] };

// Numeric slots and a closed instruction set. Helper functions can only call
// earlier definitions. Loop bounds are literals, independent of any writes in
// the body. Charge their full expansion even when a branch exits early.
type Slot = Float64Array;
const math = new Map<string, [number, (a: number, b: number, c: number) => number]>([
	["sin", [1, Math.sin]],
	["cos", [1, Math.cos]],
	["tan", [1, Math.tan]],
	["abs", [1, Math.abs]],
	["sqrt", [1, Math.sqrt]],
	["floor", [1, Math.floor]],
	["ceil", [1, Math.ceil]],
	["exp", [1, Math.exp]],
	["log", [1, Math.log]],
	["fract", [1, (a) => a - Math.floor(a)]],
	["pow", [2, Math.pow]],
	["max", [2, (a, b) => Math.max(a, b)]],
	["min", [2, (a, b) => Math.min(a, b)]],
	["mod", [2, (a, b) => a - b * Math.floor(a / b)]],
	["step", [2, (a, b) => (b < a ? 0 : 1)]],
	["mix", [3, (a, b, t) => a + (b - a) * t]],
	["clamp", [3, clamp]],
	[
		"smoothstep",
		[
			3,
			(a, b, x) => {
				const t = clamp((x - a) / (b - a));
				return t * t * (3 - 2 * t);
			},
		],
	],
	["<", [2, (a, b) => Number(a < b)]],
	[">", [2, (a, b) => Number(a > b)]],
	["<=", [2, (a, b) => Number(a <= b)]],
	[">=", [2, (a, b) => Number(a >= b)]],
	["==", [2, (a, b) => Number(a === b)]],
	["!=", [2, (a, b) => Number(a !== b)]],
	["||", [2, (a, b) => Number(!!a || !!b)]],
	["&&", [2, (a, b) => Number(!!a && !!b)]],
	["+", [2, (a, b) => a + b]],
	["-", [2, (a, b) => a - b]],
	["*", [2, (a, b) => a * b]],
	["/", [2, (a, b) => a / b]],
]);
function compilePass(source: unknown, uniforms: Map<string, Slot>, channels: Slot[], w: number, h: number) {
	if (typeof source !== "string" || source.length > 8192)
		throw new Error("Each shader pass needs up to 8192 characters of GLSL.");
	const tokens =
		source
			.replace(/\/\/[^\n]*/g, " ")
			.match(/[a-zA-Z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\+\+|[+*/<>=!\-]=|&&|\|\||\S/g) ?? [];
	if (tokens.length > 1024) fail("Pass exceeds 1024 tokens.");
	let index = 0;
	const peek = (): string => tokens[index] ?? "";
	function take(expected?: string) {
		const s = peek();
		if (!s || (expected && s !== expected))
			fail(`Expected ${expected ?? "expression"}, found ${s.slice(0, 32) || "end"}.`);
		index++;
		return s;
	}
	type Instruction = () => void;
	let vars = new Map(uniforms),
		ops: Instruction[] = [],
		extra = 0,
		flow = 0;
	let destination = new Float64Array(4),
		main = false,
		written = false;
	const helpers = new Map<string, { params: Slot[]; body: Instruction[]; result: Slot; cost: number }>();
	const coord = new Float64Array(2);
	const size = (type: string) =>
		/^(float|int|vec[234])$/.test(type) ? Number(type[3]) || 1 : fail("Expected float, int or vector.");
	const identifier = () => {
		const name = take();
		if (!/^[a-zA-Z_]\w{0,63}$/.test(name)) fail("Invalid variable name.");
		return name;
	};
	function run(body: Instruction[]) {
		for (let i = 0; i < body.length; i++) {
			body[i]();
			if (flow) break;
		}
	}
	function apply(name: string, args: Slot[]): Slot {
		const helper = helpers.get(name);
		if (helper) {
			if (helper.params.length !== args.length || args.some((v, i) => v.length !== helper.params[i].length))
				fail("Incorrect helper arguments.");
			extra += helper.cost;
			const r = new Float64Array(helper.result.length);
			ops.push(() => {
				for (let i = 0; i < args.length; i++) helper.params[i].set(args[i]);
				helper.result.fill(0);
				run(helper.body);
				flow = 0;
				r.set(helper.result);
			});
			return r;
		}
		const [a, b, c] = args;
		if (/^(float|vec[234])$/.test(name)) {
			const n = Number(name[3]) || 1,
				r = new Float64Array(n);
			if (args.length === 1 && a.length === 1) ops.push(() => r.fill(a[0]));
			else if (args.reduce((sum, v) => sum + v.length, 0) === n)
				ops.push(() => {
					let i = 0;
					for (const v of args) for (let j = 0; j < v.length; j++) r[i++] = v[j];
				});
			else fail(`Wrong ${name} size.`);
			return r;
		}
		if (name === "cross" || name === "reflect") {
			if (args.length !== 2 || a.length !== 3 || b.length !== 3) fail("Expected two vec3 arguments.");
			const r = new Float64Array(3);
			ops.push(() => {
				if (name === "cross") {
					for (let i = 0; i < 3; i++) {
						const j = (i + 1) % 3,
							k = (i + 2) % 3;
						r[i] = a[j] * b[k] - a[k] * b[j];
					}
				} else {
					const dot = 2 * (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
					for (let i = 0; i < 3; i++) r[i] = a[i] - dot * b[i];
				}
			});
			return r;
		}
		if (name === "length" || name === "dot" || name === "normalize") {
			if (!a || args.length !== (name === "dot" ? 2 : 1) || (b && b.length !== a.length))
				fail(`Invalid ${name} arguments.`);
			const r = new Float64Array(name === "normalize" ? a.length : 1);
			ops.push(() => {
				let sum = 0;
				for (let i = 0; i < a.length; i++) sum += a[i] * (b ?? a)[i];
				if (name === "normalize") for (let i = 0; i < a.length; i++) r[i] = a[i] / Math.sqrt(sum);
				else r[0] = name === "dot" ? sum : Math.sqrt(sum);
			});
			return r;
		}
		const [count, fn] = math.get(name) ?? fail(`Unsupported function: ${name.slice(0, 32)}.`);
		const n = Math.max(...args.map((v) => v.length));
		if (args.length !== count || args.some((v) => v.length !== 1 && v.length !== n)) fail(`Invalid ${name} arguments.`);
		const r = new Float64Array(n);
		ops.push(() => {
			for (let i = 0; i < n; i++) r[i] = fn(a[i] ?? a[0], b?.[i] ?? b?.[0], c?.[i] ?? c?.[0]);
		});
		return r;
	}
	function expr(min = 0, depth = 0): Slot {
		if (depth > 28) fail("Shader expression too deep.");
		const s = take();
		let a: Slot;
		if (s === "(") {
			a = expr(0, depth + 1);
			take(")");
		} else if (s === "-") a = apply("*", [Float64Array.of(-1), expr(5, depth + 1)]);
		else if (Number.isFinite(Number(s))) a = Float64Array.of(Number(s));
		else if (peek() === "(") {
			take();
			if (s === "texture") {
				const name = take(),
					channel = Number(name.slice(8));
				if (!/^iChannel[0-3]$/.test(name) || !channels[channel]) fail("Only local feedback channels can be sampled.");
				take(",");
				const uv = expr(0, depth + 1),
					r = new Float64Array(4);
				if (uv.length !== 2) fail("texture needs vec2 coordinates.");
				ops.push(() => {
					const k = 4 * (Math.floor(clamp(uv[1], 0, 0.999999) * h) * w + Math.floor(clamp(uv[0], 0, 0.999999) * w));
					for (let i = 0; i < 4; i++) r[i] = channels[channel][k + i];
				});
				a = r;
			} else {
				const args = [expr(0, depth + 1)];
				while (peek() === ",") {
					take();
					args.push(expr(0, depth + 1));
				}
				a = apply(s, args);
			}
			take(")");
		} else a = vars.get(s) ?? fail(`Unknown shader value: ${s.slice(0, 32)}.`);
		while (peek() === ".") {
			take();
			const field = take(),
				v = a;
			if (!/^[xyzwrgba]{1,4}$/.test(field)) fail("Invalid vector field.");
			const offsets = [...field].map((k) => "xyzwrgba".indexOf(k) % 4),
				r = new Float64Array(field.length);
			if (offsets.some((i) => i >= v.length)) fail("Vector field out of bounds.");
			ops.push(() => {
				for (let i = 0; i < r.length; i++) r[i] = v[offsets[i]];
			});
			a = r;
		}
		while (true) {
			const p =
				peek() === "||"
					? 1
					: peek() === "&&"
						? 2
						: ["<", ">", "<=", ">=", "==", "!="].includes(peek())
							? 3
							: ["+", "-"].includes(peek())
								? 4
								: ["*", "/"].includes(peek())
									? 5
									: 0;
			if (p <= min) break;
			a = apply(take(), [a, expr(p, depth + 1)]);
		}
		return a;
	}
	function block(depth: number, loops: number, count = 1, single = false) {
		if (depth > 10) fail("Shader blocks nested too deeply.");
		const parent = ops,
			scope = vars,
			prior = extra;
		vars = new Map(scope);
		ops = [];
		extra = 0;
		if (single && peek() !== "{") statement(depth, loops);
		else {
			take("{");
			while (peek() !== "}") statement(depth, loops);
			take("}");
		}
		const body = ops,
			cost = count * (1 + body.length + extra);
		if (cost > 24000) fail("Shader exceeds the per-pixel operation budget.");
		ops = parent;
		vars = scope;
		extra = prior + cost;
		return body;
	}
	function statement(depth: number, loops: number) {
		const token = take();
		if (token === "if") {
			take("(");
			const test = expr();
			take(")");
			const yes = block(depth + 1, loops, 1, true);
			const no = peek() === "else" ? (take(), block(depth + 1, loops, 1, true)) : [];
			ops.push(() => run(test[0] ? yes : no));
			return;
		}
		if (token === "for") {
			take("(");
			take("int");
			const key = identifier();
			take("=");
			take("0");
			take(";");
			take(key);
			take("<");
			const n = take();
			if (!/^[1-9]\d{0,2}$/.test(n) || Number(n) > 128) fail("Loop bound must be a literal from 1 to 128.");
			const count = Number(n);
			take(";");
			take(key);
			take("++");
			take(")");
			const scope = vars,
				counter = Float64Array.of(0);
			vars = new Map(scope);
			vars.set(key, counter);
			const body = block(depth + 1, loops + 1, count);
			vars = scope;
			ops.push(() => {
				for (let i = 0; i < count; i++) {
					counter[0] = i;
					run(body);
					if (flow) {
						if (flow === 1) flow = 0;
						break;
					}
				}
			});
			return;
		}
		if (token === "break" && loops) {
			take(";");
			ops.push(() => {
				flow = 1;
			});
			return;
		}
		if (token === "return") {
			const target = destination,
				value = main ? null : expr();
			take(";");
			if (value && value.length !== target.length) fail("Wrong return type.");
			ops.push(() => {
				if (value) target.set(value);
				flow = 2;
			});
			return;
		}
		const decl = /^(float|int|vec[234])$/.test(token),
			key = decl ? identifier() : token;
		if (decl) vars.set(key, new Float64Array(size(token)));
		const target = vars.get(key) ?? fail("Unsupported statement or assignment.");
		if (uniforms.has(key)) fail("Uniforms are read only.");
		const op = take();
		if (!["=", "+=", "-=", "*=", "/="].includes(op)) fail("Expected an assignment.");
		const rhs = expr();
		take(";");
		const value = op === "=" ? rhs : apply(op[0], [target, rhs]);
		if (target.length !== value.length) fail("Assignment size mismatch.");
		if (target === destination) written = true;
		ops.push(() => target.set(value));
	}
	while (peek() !== "void") {
		if (helpers.size >= 8) fail("Use up to eight helpers.");
		destination = new Float64Array(size(take()));
		const name = identifier();
		take("(");
		if (helpers.has(name)) fail("Duplicate helper name.");
		vars = new Map(uniforms);
		const params: Slot[] = [];
		do {
			const slot = new Float64Array(size(take()));
			params.push(slot);
			vars.set(identifier(), slot);
			if (peek() !== ",") break;
			take(",");
		} while (true);
		take(")");
		extra = 0;
		const body = block(0, 0);
		helpers.set(name, { params, body, result: destination, cost: extra });
	}
	main = true;
	vars = new Map(uniforms);
	destination = new Float64Array(4);
	take("void");
	take("mainImage");
	take("(");
	take("out");
	take("vec4");
	vars.set(identifier(), destination);
	take(",");
	if (peek() === "in") take();
	take("vec2");
	vars.set(identifier(), coord);
	take(")");
	extra = 0;
	const body = block(0, 0);
	if (peek() || !written) fail("Use one mainImage assigning a vec4.");
	return {
		cost: extra,
		render: function* (target: Slot) {
			for (let y = 0, k = 0; y < h; y++)
				for (let x = 0; x < w; x++) {
					if (k % (extra > 2000 ? 8 : 128) === 0) yield;
					coord[0] = x + 0.5;
					coord[1] = y + 0.5;
					flow = 0;
					destination.fill(0);
					run(body);
					for (let i = 0; i < 4; i++) target[k++] = num(destination[i]);
				}
		},
	};
}
function shader(p: Props, aspect: number) {
	const passes = Array.isArray(p.buffers) ? p.buffers : [];
	if (passes.length > 4 || (Array.isArray(p.textures) && p.textures.length))
		fail("Use up to four local buffers without image textures.");
	const slots = new Map<string, Slot>();
	if (Object.keys(p.inputs ?? {}).length > 16) fail("Use up to 16 shader inputs.");
	for (const [k, v] of Object.entries(p.inputs ?? {}).slice(0, 16))
		slots.set(k, Float64Array.of(v === true ? 1 : num(v)));
	const time = Float64Array.of(0),
		delta = time.slice(),
		frame = time.slice(),
		mouse = new Float64Array(4),
		camera = mouse.slice();
	const resolution = Float64Array.of(1, 1, 1);
	slots.set("iResolution", resolution);
	slots.set("iTime", time);
	slots.set("iTimeDelta", delta);
	slots.set("iFrame", frame);
	slots.set("iCamera", camera);
	slots.set("iMouse", mouse);
	const buffers: Slot[] = passes.map(() => new Float64Array(0));
	const compile = (w: number, h: number) => [...passes, p.code].map((pass) => compilePass(pass, slots, buffers, w, h));
	const cost = compile(1, 1).reduce((n, p) => n + p.cost, 0);
	const pixels = Math.min(14000 / (passes.length + 1), 2200000 / cost ** 0.7);
	const h = Math.ceil(Math.sqrt(pixels / clamp(aspect, 0.15, 7))),
		w = Math.ceil(h * clamp(aspect, 0.15, 7));
	resolution.set([w, h, 1]);
	const programs = compile(w, h);
	const empty = () => new Float64Array(w * h * 4),
		next: Slot[] = passes.map(empty),
		output = empty();
	for (let i = 0; i < buffers.length; i++) buffers[i] = empty();
	const layer = document.createElement("canvas");
	layer.width = w;
	layer.height = h;
	const pen = layer.getContext("2d") ?? fail("Canvas unavailable.");
	const image = pen.createImageData(w, h);
	function* frameWork(v: View) {
		time[0] = v.t;
		delta[0] = v.dt;
		frame[0] = v.frame;
		camera.set([v.yaw, v.pitch, v.zoom, 0]);
		mouse.set(v.mouse.map((n, i) => n * (i % 2 ? h : w)));
		for (let i = 0; i < programs.length; i++) {
			yield* programs[i].render(next[i] ?? output);
			if (i < buffers.length) {
				const back = buffers[i];
				buffers[i] = next[i];
				next[i] = back;
			}
		}
	}
	// Keep the last complete frame on screen while a complex pass yields to the UI.
	let pending: Generator<void> | undefined;
	return (ctx: CanvasRenderingContext2D, v: View, width: number, height: number) => {
		pending ??= frameWork(v);
		const deadline = performance.now() + 10;
		while (!pending.next().done) if (performance.now() > deadline) return false;
		pending = undefined;
		ctx.clearRect(0, 0, width, height);
		for (let y = 0, k = 0; y < h; y++)
			for (let x = 0; x < w; x++, k += 4) {
				const i = 4 * ((h - y - 1) * w + x),
					alpha = p.blend === "light" ? clamp(Math.max(output[k], output[k + 1], output[k + 2])) : 1;
				for (let j = 0; j < 3; j++) image.data[i + j] = (255 * output[k + j]) / (alpha || 1);
				image.data[i + 3] = 255 * (p.blend === "opaque" ? 1 : alpha * output[k + 3]);
			}
		pen.putImageData(image, 0, 0);
		ctx.drawImage(layer, 0, 0, width, height);
		if (num(p.bloom) > 0) {
			ctx.save();
			ctx.globalCompositeOperation = "lighter";
			ctx.globalAlpha = clamp(num(p.bloom) * 0.4);
			ctx.filter = "blur(7px)";
			ctx.drawImage(layer, 0, 0, width, height);
			ctx.restore();
		}
		return true;
	};
}

const tones = new Map(
	Object.entries({
		accent: "information",
		text: "primary",
		muted: "secondary",
		faint: "tertiary",
		good: "positive",
		warn: "warning",
		bad: "negative",
		info: "information",
		chart1: "information",
		chart2: "positive",
		chart3: "message-sender-3",
		chart4: "message-sender-4",
		chart5: "message-sender-5",
		chart6: "message-sender-6",
	}),
);
type Paint = {
	points: Vec3[];
	color: string;
	material?: Material;
	stroke?: number;
	radius?: number;
	sprite?: boolean;
	label?: string;
	hint?: string;
	platform?: boolean;
};
function geometry(objects: SceneObject[], lighting?: Lighting) {
	const items: Paint[] = [];
	let assets = false;
	let environment: { sample: Lighting["sample"]; intensity: number } | undefined;
	function add(item: Paint) {
		if (items.length >= 11000) fail("Scene exceeds 11000 drawing primitives. Reduce detail.");
		items.push(item);
	}
	function line(a: Vec3, b: Vec3, color: string, stroke = 1) {
		add({ points: [a, b], color, stroke });
	}
	// Wide bases intersect a mesh in projection. Sorting their whole cap by
	// centroid alone hides the far half of a model resting on the base.
	let meshFloor = Infinity;
	for (const obj of objects)
		if (obj.shape === "mesh") for (const v of obj.vertices) meshFloor = Math.min(meshFloor, v[1]);
	for (const o of objects) {
		if (o.shape === "environment" && lighting?.path === o.src) {
			environment = { sample: lighting.sample, intensity: o.intensity };
			continue;
		}
		if (("src" in o && o.src) || ("material" in o && o.material.texture)) assets = true;
		if (o.shape === "model" || o.shape === "environment") continue;
		if (o.shape === "point" || o.shape === "sprite" || o.shape === "label" || o.shape === "sphere") {
			const point: Paint = { points: [o.at], color: o.shape === "sphere" ? o.material.color : o.color };
			if (o.shape === "sphere") Object.assign(point, { radius: Math.abs(o.radius), material: o.material });
			if (o.shape === "sprite") Object.assign(point, { radius: clamp(o.size / 2, 1, 200), sprite: true });
			if (o.shape === "point") Object.assign(point, { radius: o.radius, hint: o.hint?.slice(0, 150) });
			if (o.shape === "label")
				Object.assign(point, { label: o.text.slice(0, 90), radius: { xs: 11, sm: 12, body: 14, lg: 16 }[o.size] });
			add(point);
			continue;
		}
		if (o.shape === "axes") {
			for (let i = 0; i < 3; i++) {
				const v: [number, number, number] = [0, 0, 0];
				v[i] = o.size;
				const color = `chart${i + 1}`;
				line([0, 0, 0], v, color, 2);
				if (o.labels) add({ points: [v], color, label: o.labels[i].slice(0, 50), radius: 12 });
			}
			continue;
		}
		if (o.shape === "grid") {
			const r = o.size / 2,
				n = Math.min(60, Math.floor(r / o.step));
			for (let i = -n; i <= n; i++) {
				const a = i * o.step;
				line([-r, o.y, a], [r, o.y, a], "border");
				line([a, o.y, -r], [a, o.y, r], "border");
			}
			continue;
		}
		if (o.shape === "line") {
			line(o.from, o.to, o.color, o.width);
			continue;
		}
		if (o.shape === "path") {
			for (let i = 1; i < o.points.length; i++) line(o.points[i - 1], o.points[i], o.color, o.width);
			continue;
		}
		const mat = o.material;
		const face = (points: Vec3[], color = mat.color, wire = false) =>
			add({
				points,
				color,
				material: mat,
				stroke: wire ? 1 : undefined,
				platform:
					o.shape === "cylinder" && Number.isFinite(meshFloor) && o.at[1] + Math.abs(o.height) / 2 <= meshFloor + 1e-6,
			});
		if (o.shape === "mesh") {
			for (const f of o.faces) face(f.map((i) => o.vertices[i]));
		}
		if (o.shape === "box") {
			const [a, b, c] = o.rotate.map((x) => (x * Math.PI) / 180),
				{ cos, sin } = Math;
			const corners = Array.from({ length: 8 }, (_, i): Vec3 => {
				let [x, y, z] = o.size.map((s, j) => s * (((i >> j) & 1) - 0.5));
				[y, z] = [cos(a) * y - sin(a) * z, sin(a) * y + cos(a) * z];
				[x, z] = [cos(b) * x + sin(b) * z, cos(b) * z - sin(b) * x];
				return [o.at[0] + cos(c) * x - sin(c) * y, o.at[1] + sin(c) * x + cos(c) * y, o.at[2] + z];
			});
			for (const f of [
				[0, 1, 3, 2],
				[4, 5, 7, 6],
				[0, 1, 5, 4],
				[2, 3, 7, 6],
				[0, 2, 6, 4],
				[1, 3, 7, 5],
			])
				face(f.map((i) => corners[i]));
		}
		if (o.shape === "cylinder") {
			const ring = (dy: number) =>
				Array.from({ length: o.detail }, (_, i): Vec3 => {
					const a = (i * 2 * Math.PI) / o.detail;
					return [o.at[0] + o.radius * Math.cos(a), o.at[1] + dy, o.at[2] + o.radius * Math.sin(a)];
				});
			const a = ring(o.height / 2),
				b = ring(-o.height / 2);
			face(a);
			face(b);
			for (let i = 0; i < a.length; i++) {
				const j = (i + 1) % a.length;
				face([a[i], a[j], b[j], b[i]]);
			}
		}
		if (o.shape === "surface") {
			const vals = o.values.flat(),
				lo = Math.min(...vals),
				hi = Math.max(...vals);
			const rows = o.values.map((row, j) =>
				row.map(
					(y, i): Vec3 => [
						o.x[0] + ((o.x[1] - o.x[0]) * i) / (row.length - 1),
						y,
						o.z[0] + ((o.z[1] - o.z[0]) * j) / (o.values.length - 1),
					],
				),
			);
			const step = Math.max(1, Math.ceil(Math.max(rows.length, rows[0].length) / 60));
			for (let j = 0; j < rows.length - 1; j += step)
				for (let i = 0; i < rows[j].length - 1; i += step) {
					const x = Math.min(i + step, rows[j].length - 1),
						z = Math.min(j + step, rows.length - 1),
						a = rows[j][i];
					face(
						[a, rows[j][x], rows[z][x], rows[z][i]],
						o.colors?.[Math.round(((a[1] - lo) / (hi - lo || 1)) * (o.colors.length - 1))],
						o.wire,
					);
				}
		}
	}
	return { items, assets, environment };
}
type Hint = { x: number; y: number; text: string };
function draw(
	ctx: CanvasRenderingContext2D,
	items: Paint[],
	v: View,
	w: number,
	h: number,
	env: ReturnType<typeof geometry>["environment"],
) {
	const lo = [Infinity, Infinity, Infinity],
		hi = lo.map(() => -Infinity),
		hints: Hint[] = [];
	for (const item of items)
		for (const p of item.points)
			for (let i = 0; i < 3; i++) {
				if (!Number.isFinite(p[i]) || Math.abs(p[i]) > 1e7) fail("Coordinates out of range.");
				const r = item.material ? (item.radius ?? 0) : 0;
				lo[i] = Math.min(lo[i], p[i] - r);
				hi[i] = Math.max(hi[i], p[i] + r);
			}
	const center = lo.map((a, i) => (a + hi[i]) / 2),
		span = hi.map((b, i) => b - lo[i]);
	// Fit a stable horizontal orbit envelope rather than leaving flat scenes
	// confined to a square at the center of a wide pane.
	const diameter = Math.hypot(span[0], span[2]);
	const extent = diameter * Math.abs(Math.sin(v.pitch)) + span[1] * Math.abs(Math.cos(v.pitch));
	const scale =
		Math.min(
			w / Math.max(0.001, diameter),
			h / Math.max(0.001, extent),
			(1.35 * Math.min(w, h)) / Math.max(...span, 0.001),
		) *
		0.88 *
		v.zoom;
	const cy = Math.cos(v.yaw),
		sy = Math.sin(v.yaw),
		cx = Math.cos(v.pitch),
		sx = Math.sin(v.pitch);
	function project(p: Vec3): Vec3 {
		const x = p[0] - center[0],
			y = p[1] - center[1],
			z = p[2] - center[2],
			depth = x * sy + z * cy;
		return [w / 2 + scale * (x * cy - z * sy), h / 2 + scale * (depth * sx - y * cx), scale * (y * sx + depth * cx)];
	}
	const style = getComputedStyle(ctx.canvas),
		colors = new Map<string, string>();
	function resolve(token: string) {
		if (colors.has(token)) return colors.get(token)!;
		const color = token.startsWith("#")
			? token
			: style
					.getPropertyValue(
						`--semantic-color-${token === "border" ? "border-secondary" : "text-" + (tones.get(token) ?? "primary")}`,
					)
					.trim() || style.color;
		colors.set(token, color);
		return color;
	}
	const order = items
		.map((item) => {
			const pts = item.points.map(project);
			return { item, pts, z: item.label ? Infinity : pts.reduce((t, p) => t + p[2], 0) / pts.length };
		})
		.sort((a, b) => (Number(!!b.item.platform) - Number(!!a.item.platform)) * Math.sign(sx) || a.z - b.z);
	let ink = 0;
	for (const { item, pts } of order) {
		const [[x, y], b, c] = pts,
			color = resolve(item.color),
			mat = item.material;
		ctx.save();
		ctx.fillStyle = color;
		ctx.strokeStyle = color;
		if (mat?.glass) ctx.globalAlpha = 0.32;
		if (item.label !== undefined) {
			ctx.textAlign = "center";
			ctx.font = `500 ${item.radius}px sans-serif`;
			ctx.fillText(item.label, clamp(x, 18, w - 18), clamp(y, 15, h - 4), w * 0.65);
		} else if (item.radius !== undefined) {
			const r = clamp(item.radius * (mat ? scale : 1), 0, Math.max(w, h) * 3);
			ink += r * r;
			if (mat?.glow) {
				ctx.shadowBlur = Math.min(24, mat.glow * 8);
				ctx.shadowColor = color;
			}
			if (mat || item.sprite) {
				const g = ctx.createRadialGradient(x - r * 0.26, y - r * 0.33, 0, x, y, r);
				g.addColorStop(0, item.sprite ? color : "white");
				g.addColorStop(mat?.metal ? 0.18 : 0.48, color);
				g.addColorStop(1, item.sprite ? "transparent" : "rgba(0,0,0,0.94)");
				ctx.fillStyle = g;
			}
			ctx.beginPath();
			ctx.arc(x, y, r, 0, Math.PI * 2);
			ctx.fill();
			if (item.hint) hints.push({ x, y, text: item.hint });
		} else {
			ctx.beginPath();
			ctx.moveTo(x, y);
			for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
			if (c) ctx.closePath();
			if (item.stroke) {
				ctx.lineWidth = item.stroke;
				ctx.stroke();
			} else if (c) {
				const u = b.map((n, i) => n - pts[0][i]),
					t = c.map((n, i) => n - pts[0][i]);
				const nx = u[1] * t[2] - u[2] * t[1],
					ny = u[2] * t[0] - u[0] * t[2],
					nz = u[0] * t[1] - u[1] * t[0];
				ink += Math.abs(nz);
				let light = Math.abs(-0.36 * nx - 0.76 * ny + 0.54 * nz) / (Math.hypot(nx, ny, nz) || 1);
				if (env) {
					const norm = Math.hypot(nx, ny, nz) || 1;
					const ux = nx / norm,
						uy = ny / norm,
						uz = nz / norm;
					const rx = 2 * ux * uz,
						ry = 2 * uy * uz,
						rz = 2 * uz * uz - 1;
					const d = ry * sx + rz * cx;
					const reflected = env.sample(rx * cy + d * sy, -ry * cx + rz * sx, d * cy - rx * sy);
					light = clamp(0.4 * light + reflected * env.intensity * (0.65 + (mat?.metal ?? 0) * 0.6));
				}
				if (mat?.glow) {
					ctx.shadowColor = color;
					ctx.shadowBlur = 5 * mat.glow;
				}
				ctx.fill();
				ctx.shadowBlur = 0;
				if (mat?.glass) ctx.stroke();
				else {
					ctx.fillStyle = `rgba(0,0,0,${clamp(0.54 - light * 0.53 - (mat?.glow ?? 0))})`;
					ctx.fill();
				}
			}
		}
		ctx.restore();
		if (ink > 80 * w * h) fail("Too many overlapping shapes. Reduce zoom or object count.");
	}
	return hints;
}

export function Graphics({
	node,
	resolveModels,
	light,
}: ExtraProps & { light?: Lighting | undefined; resolveModels?: (objects: SceneObject[]) => SceneObject[] }) {
	const p = node.props,
		isShader = node.type === "Shader",
		spin = clamp(num(p.spin), -12, 12);
	const orbit = p.orbit !== false && (!isShader || p.orbit === true),
		moving = !!spin || (p.animate ?? (isShader || isFunctionValue(p.objects))) === true;
	const canvas = useRef<HTMLCanvasElement>(null),
		request = useRef(() => {}),
		hints = useRef<Hint[]>([]),
		drag = useRef<number | null>(null);
	const offset = useRef({ yaw: 0, pitch: 0, zoom: 1, t: 0, frame: 0, mouse: [0, 0, 0, 0] });
	const [paused, setPaused] = useState(
		() => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches,
	);
	const stopped = useRef(paused);
	const [error, setError] = useState(""),
		[hint, setHint] = useState(""),
		[resetId, restart] = useState(0);
	function adjust(yaw = 0, pitch = 0, factor = 1) {
		const d = offset.current;
		d.yaw += yaw;
		d.pitch = clamp(d.pitch + pitch, -3, 3);
		d.zoom = clamp(d.zoom * factor, 0.25, 5);
		request.current();
	}
	function reset() {
		Object.assign(offset.current, { yaw: 0, pitch: 0, zoom: 1, t: 0, frame: 0, mouse: [0, 0, 0, 0] });
		setHint("");
		restart((i) => i + 1);
	}
	useEffect(() => {
		const el = canvas.current;
		if (!el) return;
		const ctx = el.getContext("2d");
		if (!ctx) {
			setError("Canvas is not available.");
			return;
		}
		const { camera } = readCamera(p.camera);
		let inProgress = false,
			visible = true,
			id = 0,
			last = 0,
			width = 0,
			dirty = true,
			delay = isShader ? 65 : 42;
		let program: ReturnType<typeof shader> | undefined, model: ReturnType<typeof geometry> | undefined;
		const d = offset.current;
		function queue() {
			if (!id && visible) id = requestAnimationFrame(paint);
		}
		function paint(now: number) {
			id = 0;
			if (!visible || !el || !ctx) return;
			const playing = !stopped.current && moving;
			if (!playing && !dirty && !inProgress) {
				last = 0;
				return;
			}
			if (!dirty && !inProgress && now - last < delay) {
				queue();
				return;
			}
			const start = performance.now();
			const dt = playing && last ? clamp((now - last) / 1000, 0, 0.5) : 0;
			if (!inProgress) {
				dirty = false;
				last = now;
				d.t += dt;
			}
			const w = Math.min(1400, el.clientWidth),
				h = el.clientHeight;
			if (!w || !h) return;
			const ratio = Math.min(2, devicePixelRatio || 1);
			if (width !== w || el.height !== Math.round(h * ratio)) {
				width = w;
				el.width = Math.round(w * ratio);
				el.height = Math.round(h * ratio);
				program = undefined;
			}
			const v = {
				yaw: camera.yaw + d.yaw + d.t * spin,
				pitch: clamp(camera.pitch + d.pitch, -1.56, 1.56),
				zoom: clamp(camera.zoom * d.zoom, 0.2, 6),
				t: d.t,
				frame: d.frame,
				mouse: d.mouse,
				dt,
			};
			ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
			if (!isShader) ctx.clearRect(0, 0, w, h);
			try {
				if (isShader) {
					program ??= shader(p, w / h);
					inProgress = !program(ctx, v, w, h);
					if (inProgress) {
						queue();
						return;
					}
					d.frame++;
					setError("");
				} else {
					if (!model || (isFunctionValue(p.objects) && p.animate !== false)) {
						const scene = readScene(p.objects, d.t);
						if (scene.errors.length) fail(scene.errors[0]);
						model = geometry(resolveModels ? resolveModels(scene.objects) : scene.objects, light);
					}
					hints.current = draw(ctx, model.items, v, w, h, model.environment);
					setError(
						model.assets
							? "Unsupported assets skipped. Showing local geometry and colors."
							: model.items.length
								? ""
								: "No objects to display.",
					);
				}
			} catch (e) {
				setError(
					(isShader ? "Local shader subset: " : "") +
						(e instanceof Error ? e.message.slice(0, 240) : "Unable to draw."),
				);
				return;
			}
			delay = Math.max(isShader ? 65 : 42, 4 * (performance.now() - start));
			if (playing || dirty) queue();
		}
		request.current = () => {
			dirty = true;
			queue();
		};
		const resize = new ResizeObserver(request.current);
		resize.observe(el);
		const observer =
			typeof IntersectionObserver !== "undefined"
				? new IntersectionObserver(([entry]) => {
						visible = entry.isIntersecting;
						last = 0;
						if (visible) request.current();
					})
				: null;
		observer?.observe(el);
		if (!observer) queue();
		function wheel(e: WheelEvent) {
			if (orbit && (e.metaKey || e.ctrlKey)) {
				e.preventDefault();
				adjust(0, 0, Math.exp(-e.deltaY * 0.004));
			}
		}
		el.addEventListener("wheel", wheel, { passive: false });
		return () => {
			visible = false;
			cancelAnimationFrame(id);
			resize.disconnect();
			observer?.disconnect();
			el.removeEventListener("wheel", wheel);
		};
	}, [p, isShader, spin, moving, orbit, resetId, resolveModels, light]);
	function pointer(e: React.PointerEvent<HTMLCanvasElement>, down = false) {
		const r = e.currentTarget.getBoundingClientRect(),
			m = offset.current.mouse,
			x = clamp((e.clientX - r.left) / r.width),
			y = clamp(1 - (e.clientY - r.top) / r.height);
		if (down) {
			drag.current = e.pointerId;
			m[2] = Math.max(x, 0.001);
			m[3] = y;
			e.currentTarget.setPointerCapture(e.pointerId);
		} else if (drag.current === e.pointerId && orbit) adjust((m[0] - x) * r.width * 0.01, (m[1] - y) * r.height * 0.01);
		m[0] = x;
		m[1] = y;
		if (isShader) request.current();
		else {
			const found = hints.current.find(
				(pt) => Math.hypot(pt.x - x * Math.min(1400, r.width), pt.y - (1 - y) * r.height) < 18,
			);
			setHint(found?.text ?? "");
		}
	}
	function release() {
		drag.current = null;
		offset.current.mouse[2] = -Math.abs(offset.current.mouse[2]);
		if (isShader) request.current();
	}
	const instructions = orbit ? "Drag or use arrow keys to rotate. Use + or − to zoom." : "";
	return (
		<div className={css.viewer}>
			<canvas
				ref={canvas}
				className={css.frame}
				// ui-audit: inline — canvas height and pointer affordance depend on the scene parameters
				style={{
					height: clamp(num(p.height, 320), 120, 720),
					cursor: orbit ? "grab" : isShader ? "crosshair" : "default",
				}}
				tabIndex={0}
				aria-label={`${isShader ? "Shader" : "3D scene"}. ${instructions} ${!isShader ? "Press H to cycle point hints." : ""}`}
				onPointerDown={(e) => pointer(e, true)}
				onPointerMove={(e) => pointer(e)}
				onPointerUp={release}
				onPointerCancel={release}
				onDoubleClick={reset}
				onKeyDown={(e) => {
					const list = hints.current;
					if (e.key.toLowerCase() === "h" && list.length) {
						setHint(list[(list.findIndex((v) => v.text === hint) + 1) % list.length].text);
						return;
					}
					if (!orbit) return;
					switch (e.key) {
						case "ArrowLeft":
							adjust(-0.15);
							break;
						case "ArrowRight":
							adjust(0.15);
							break;
						case "ArrowUp":
							adjust(0, 0.15);
							break;
						case "ArrowDown":
							adjust(0, -0.15);
							break;
						case "-":
							adjust(0, 0, 0.8);
							break;
						case "+":
						case "=":
							adjust(0, 0, 1.25);
							break;
						case "Home":
							reset();
							break;
						default:
							return;
					}
					e.preventDefault();
				}}
			/>
			{error && (
				<div className={css.note} role="status">
					{error}
				</div>
			)}
			<div className={css.tools}>
				{orbit && !hint && <span className={css.note}>Drag to rotate</span>}
				{moving && (
					<Button
						hierarchy="tertiary"
						onClick={() => {
							stopped.current = !paused;
							setPaused(!paused);
							if (paused) request.current();
						}}
					>
						{paused ? "Play" : "Pause"}
					</Button>
				)}
				{orbit && (
					<>
						<Button hierarchy="tertiary" aria-label="Zoom out" onClick={() => adjust(0, 0, 0.8)}>
							−
						</Button>
						<Button hierarchy="tertiary" aria-label="Zoom in" onClick={() => adjust(0, 0, 1.25)}>
							+
						</Button>
					</>
				)}
				{(moving || orbit || isShader) && (
					<Button hierarchy="tertiary" onClick={reset}>
						Reset
					</Button>
				)}
				{hint && (
					<span className={css.note} role="status">
						{hint}
					</span>
				)}
			</div>
		</div>
	);
}

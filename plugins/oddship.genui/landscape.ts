// SPDX-License-Identifier: MIT
// Fixed pigments for offline illustration content, independent of the surrounding UI theme.
const colors = {
	harbor: ["#5f9eb6", "#f4dfbb", "#fff9d6", "#749da3", "#366b80", "#193e56", "#102c41"],
	peaks: ["#3c7997", "#ffd6b3", "#fff3d4", "#8fa3b7", "#547891", "#244562", "#152a41"],
	grove: ["#639889", "#ffe5aa", "#fff8cd", "#96b494", "#548774", "#215955", "#0a333a"],
	dusk: ["#43365c", "#ff955e", "#ffe4a1", "#bd655d", "#884762", "#503456", "#211e3d"],
	dawn: ["#b65967", "#ffcf86", "#fff9d7", "#b87868", "#835061", "#4b3859", "#2a2747"],
} as const;
const store = new Map<string, ImageData>();
export function landscape(id: string) {
	if (!Object.hasOwn(colors, id) || typeof document === "undefined") return null;
	const cached = store.get(id);
	if (cached) return cached;
	const canvas = document.createElement("canvas");
	canvas.width = 900;
	canvas.height = 540;
	const context = canvas.getContext("2d");
	if (!context) return null;
	const c = context;
	const [sky, haze, light, far, mid, near, ink] = colors[id as keyof typeof colors];
	let seed = 531;
	const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
	const wash = (y: number, end: number, a: string, b: string) => {
		const g = c.createLinearGradient(0, y, 0, end);
		g.addColorStop(0, a);
		g.addColorStop(1, b);
		c.fillStyle = g;
		c.fillRect(0, y, 900, end - y);
	};
	const path = (color: string, pts: number[]) => {
		c.fillStyle = color;
		c.beginPath();
		for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
		c.closePath();
		c.fill();
	};
	const boat = id === "harbor",
		forest = id === "grove",
		mount = id === "peaks" || id === "dawn";
	const sx = boat ? 325 : forest ? 420 : 650,
		sy = boat ? 203 : forest ? 216 : mount ? 160 : 233;
	wash(0, 365, sky, haze);
	c.fillStyle = haze;
	c.fillRect(0, 365, 900, 180);
	c.fillStyle = light;
	c.beginPath();
	c.arc(sx, sy, boat ? 42 : forest ? 65 : mount ? 54 : 98, 0, Math.PI * 2);
	c.fill();
	for (let i = 0; i < 75; i++) {
		c.globalAlpha = rnd() * 0.15;
		c.fillRect(rnd() * 940 - 65, 80 + rnd() * 182, 30 + rnd() * 160, 1 + rnd() * 4);
	}
	c.globalAlpha = 1;
	function tree(x: number, y: number, h: number, color: string) {
		c.fillStyle = color;
		c.fillRect(x - h * 0.007, y - h * 0.56, h * 0.014, h * 0.56);
		for (let j = 1; j <= 13; j++) {
			const t = j / 14,
				w = h * t * (0.12 + 0.1 * rnd());
			path(color, [x, y - h + h * (t - 0.13), x - w, y - h + h * t, x, y - h + h * (t - 0.045), x + w, y - h + h * t]);
		}
	}
	function hills(layer: number, col: string, trees: boolean) {
		let jitter = 0;
		const pts = [0, 540];
		for (let x = 0; x <= 900; x += 3) {
			jitter = jitter * 0.94 + (rnd() - 0.5) * 5;
			const y = 232 + layer * 48 + 47 * Math.sin(x / 171 + layer * 3) + 23 * Math.sin(x / 84 + layer) + jitter;
			pts.push(x, y);
			if (trees) tree(x, y + 9, (10 + rnd() * 17) * (1 + layer * 0.55), col);
		}
		path(col, [...pts, 900, 540]);
	}
	hills(0, far, forest);
	hills(1, mid, forest);
	if (mount) {
		path(
			near,
			[
				0, 345, 146, 253, 195, 266, 292, 184, 326, 178, 395, 83, 438, 156, 465, 165, 536, 250, 569, 241, 711, 361, 900,
				392, 900, 540, 0, 540,
			],
		);
		path(mid, [395, 83, 376, 194, 305, 280, 288, 264, 140, 367, 195, 266, 292, 184, 326, 178]);
		path(
			light,
			[
				395, 83, 438, 156, 465, 165, 508, 217, 442, 177, 454, 208, 416, 160, 399, 173, 395, 121, 352, 203, 349, 183,
				292, 224, 325, 206, 269, 224, 292, 184, 326, 178,
			],
		);
		path(far, [395, 83, 399, 173, 416, 160, 454, 208, 429, 161, 465, 165, 438, 156]);
	}
	if (!forest) {
		wash(332, 540, boat ? sky : far, near);
		for (let i = 0; i < 1200; i++) {
			const y = rnd() * 210,
				x = rnd() * 900;
			c.fillStyle = Math.abs(x - sx) < 15 + rnd() * (y * 0.5 + 18) ? light : rnd() > 0.5 ? haze : ink;
			c.globalAlpha = rnd() * 0.55;
			c.fillRect(x, y + 332, 2 + rnd() * 36, 0.5 + rnd() * 1.4);
		}
		c.globalAlpha = 1;
	}
	if (boat) {
		path(ink, [489, 393, 624, 393, 598, 410, 509, 410]);
		c.fillStyle = ink;
		c.fillRect(557, 228, 3, 167);
		path(light, [551, 236, 550, 384, 484, 384]);
		path(haze, [566, 269, 566, 384, 611, 384]);
		path(near, [900, 289, 747, 329, 671, 349, 900, 352]);
	} else {
		hills(3, near, forest);
		hills(5, ink, true);
		for (let i = 0; i < 35; i++)
			tree(rnd() < 0.5 ? rnd() * 224 : 900 - rnd() * 176, 550, 60 + rnd() * (forest ? 450 : 172), ink);
	}
	if (!mount) {
		c.strokeStyle = ink;
		c.lineWidth = 2;
		for (let i = 0; i < 6; i++) {
			const x = 223 + rnd() * 140,
				y = 106 + rnd() * 55;
			c.beginPath();
			c.moveTo(x - 9, y - 3);
			c.quadraticCurveTo(x - 3, y - 4, x, y + 2);
			c.quadraticCurveTo(x + 3, y - 4, x + 9, y - 3);
			c.stroke();
		}
	}
	const image = c.getImageData(0, 0, 900, 540);
	for (let i = 0; i < image.data.length; i += 4) {
		const d = (rnd() - 0.5) * 15;
		for (let j = 0; j < 3; j++) image.data[i + j] += d;
	}
	store.set(id, image);
	return image;
}

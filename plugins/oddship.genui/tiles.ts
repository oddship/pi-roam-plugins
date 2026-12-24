// SPDX-License-Identifier: MIT
// Deterministic RGBA fixtures. No bundled screenshots, font metrics or fetches.
export function tileSample(name: string) {
	if (name !== "tile:day" && name !== "tile:edit" && name !== "tile:night") return null;
	const width = 320, height = 180;
	const data = new Uint8ClampedArray(width * height * 4);
	const night = name === "tile:night";
	const palette = night ? [0x132337, 0x53989c, 0xffba77] : [0xf8efe4, 0x177971, 0xd96931];
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const col = Math.floor((x - 20) / 28), row = Math.floor((y - 20) / 28);
			const tile = x >= 20 && x < 300 && y >= 20 && y < 160 && (x - 20) % 28 < 24 && (y - 20) % 28 < 24;
			const edit = name === "tile:edit" && ((col === 2 && row === 1) || (col === 7 && row === 3));
			const colour = palette[tile ? 1 + ((col + row + Number(edit)) % 2) : 0];
			const i = 4 * (y * width + x);
			data[i] = colour >> 16;
			data[i + 1] = (colour >> 8) & 255;
			data[i + 2] = colour & 255;
			data[i + 3] = 255;
		}
	}
	return { width, height, data };
}

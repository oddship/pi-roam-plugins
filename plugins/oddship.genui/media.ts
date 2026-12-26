// SPDX-License-Identifier: MIT
export type Media = {
	kind: "media";
	source: "working" | "uploads";
	path: string;
	alt?: string;
};

const image = /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i;
export const video = /\.(mp4|m4v|mov|webm|ogv)$/i;
const invisible = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u;
const device = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

// A fence names a file, never a machine, workspace, absolute path or download address.
export function media(input: unknown): Media {
	if (!input || typeof input !== "object" || Array.isArray(input) ||
		Object.keys(input).some(key => !["kind", "source", "path", "alt"].includes(key)))
		throw new Error("Expected a media source, path and optional alt text.");
	const { kind, source, path, alt } = input as Record<string, unknown>;
	if ((kind !== undefined && kind !== "media") || (source !== "working" && source !== "uploads"))
		throw new Error("Choose working or uploads for media.");
	if (typeof path !== "string" || path.length > 1024 || invisible.test(path) || /[\\:%?#<>"|*`]/.test(path) ||
		path.startsWith("~") || (source === "uploads" && path.includes("/")) ||
		path.split("/").some(part => !part || part.startsWith(".") || part.length > 255 || part.endsWith(".") || part.trim() !== part || device.test(part)))
		throw new Error("Use a relative working-folder path or just the session upload filename.");
	if (!image.test(path) && !video.test(path)) throw new Error("Unsupported image or video extension.");
	if (alt !== undefined && (typeof alt !== "string" || !alt.trim() || alt.length > 240 || invisible.test(alt) || alt.includes("`")))
		throw new Error("Use a short, single-line media description.");
	return { kind: "media", source, path, ...(alt === undefined ? {} : { alt }) };
}

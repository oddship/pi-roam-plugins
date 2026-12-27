export function generateTopic(input: string) {
	const url = new URL(input.trim() || "https://ntfy.sh/");
	if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
		throw new Error("Invalid HTTPS server");
	const random = crypto.getRandomValues(new Uint8Array(24));
	return new URL(Array.from(random, (b) => b.toString(16).padStart(2, "0")).join(""), url).href;
}

export const exampleUrl = "https://example.org/";
export const exampleVersion = "example-readonly-v1";
export function exampleRequest(q: { url: string; method: string }) {
	return q.url === exampleUrl && q.method === "GET" && Object.keys(q).length === 2;
}

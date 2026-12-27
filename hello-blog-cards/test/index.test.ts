import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
import { extract } from "../src/index.ts";

it("reads only page metadata, decoding entities once", async () => {
	const meta = await extract(
		'<html><head><title>A &amp; B</title><meta property="og:title" content="한글 &amp; 제목"><meta name="description" content="소개"><meta property="og:image" content="/img.jpg"></head></html>',
	);
	expect(meta.title).toBe("A & B");
	expect(meta["og:title"]).toBe("한글 & 제목");
	expect(meta.description).toBe("소개");
	expect(meta["og:image"]).toBe("/img.jpg");
});
it("rejects foreign origins, local and token-bearing URLs before fetching", async () => {
	for (const [origin, body, status] of [
		["https://elsewhere.org", "https://example.org", 403],
		["https://kimkm1697.github.io", "https://localhost/", 400],
		["https://kimkm1697.github.io", "https://example.org/?token=x", 400],
	] as const) {
		const response = await exports.default.fetch("https://example.com/preview", {
			method: "POST",
			headers: { origin },
			body,
		});
		expect(response.status).toBe(status);
	}
});

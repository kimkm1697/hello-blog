import { env } from "cloudflare:workers";
import { decodeHTML } from "entities";
import { previewUrl, fields, redirectTo } from "../../src/lib/preview-fields.js";

const origin = "https://kimkm1697.github.io";
const cors = {
	"Access-Control-Allow-Origin": origin,
	"Cache-Control": "no-store",
	Vary: "Origin",
	"X-Content-Type-Options": "nosniff",
};
const fail = (status: number) =>
	Response.json({ status: "unavailable" }, { headers: cors, status });

async function limited(stream: ReadableStream<unknown>, max: number, stopAtHead = false) {
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	let value = "";
	let remaining = max;
	try {
		while (remaining > 0) {
			const { done, value: part } = await reader.read();
			if (done) {
				break;
			}
			if (!ArrayBuffer.isView(part)) {
				throw Error("Invalid response");
			}
			value += decoder.decode(
				new Uint8Array(part.buffer, part.byteOffset, Math.min(part.byteLength, remaining)),
				{ stream: true },
			);
			remaining -= part.byteLength;
			if (stopAtHead && /<\/head\s*>/i.test(value)) {
				break;
			}
		}
		if (!stopAtHead && remaining <= 0) {
			throw Error("size");
		}
		return value + decoder.decode();
	} finally {
		await reader.cancel().catch(() => {});
	}
}
export async function extract(html: string) {
	const meta: Record<string, string> = {};
	let title = "";
	const rewriter = new HTMLRewriter()
		.on("title", {
			text(part) {
				if (title.length < 512) {
					title += part.text;
				}
			},
		})
		.on("meta", {
			element(el) {
				const name = (
					el.getAttribute("property") ||
					el.getAttribute("name") ||
					el.getAttribute("http-equiv") ||
					""
				).toLowerCase();
				if (
					!/^(?:og:(?:title|description|image(?::url|:secure_url)?)|twitter:(?:title|description|image(?::src)?)|description|refresh)$/.test(
						name,
					)
				) {
					return;
				}
				const value = el.getAttribute("content");
				if (value && !meta[name]) {
					meta[name] = decodeHTML(value.slice(0, 3072));
				}
			},
		});
	// The input and output are bounded to the initial part of the document.
	await rewriter.transform(new Response(html)).arrayBuffer();
	meta.title = decodeHTML(title);
	return meta;
}

async function preview(first: URL) {
	const signal = AbortSignal.timeout(7500);
	let current: URL | null = first;
	for (let hop = 0; current && hop < 5; hop++) {
		const res: Response = await fetch(current.href, {
			signal,
			redirect: "manual",
			headers: {
				Accept: "text/html, application/xhtml+xml",
				"User-Agent": "KevinsNotes-Preview/1.0 (+https://kimkm1697.github.io/hello-blog/)",
			},
		});
		const location = res.headers.get("location");
		if (res.status >= 300 && res.status < 400 && location) {
			await res.body?.cancel();
			current = previewUrl(location, current);
			continue;
		}
		if (
			!res.ok ||
			!res.body ||
			!/^(text\/html|application\/xhtml\+xml)\b/i.test(res.headers.get("content-type") || "")
		) {
			await res.body?.cancel();
			break;
		}
		const meta = await extract(await limited(res.body, 196_608, true));
		const next = redirectTo(meta.refresh, current);
		if (!next) {
			return fields(meta, current);
		}
		current = next;
	}
	return null;
}

export default {
	async fetch(request: Request): Promise<Response> {
		if (new URL(request.url).pathname !== "/preview" || request.headers.get("origin") !== origin) {
			return new Response(null, { status: 403 });
		}
		if (
			request.method !== "POST" ||
			!request.body ||
			!/^text\/plain\b/i.test(request.headers.get("content-type") || "")
		) {
			return fail(405);
		}
		if (Number(request.headers.get("content-length")) > 3000) {
			return fail(413);
		}
		const { success } = await env.LIMIT.limit({
			key: request.headers.get("cf-connecting-ip") || "anonymous",
		});
		if (!success) {
			return fail(429);
		}
		try {
			const url = previewUrl(await limited(request.body, 3001));
			if (!url || url.origin === origin) {
				return fail(400);
			}
			const data = await preview(url);
			return data ? Response.json({ status: "success", data }, { headers: cors }) : fail(422);
		} catch {
			return fail(502);
		}
	},
} satisfies ExportedHandler;

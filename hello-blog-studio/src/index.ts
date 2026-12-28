import { env } from "cloudflare:workers";
import { base64url, EncryptJWT, jwtDecrypt } from "jose";

const site = "https://kimkm1697.github.io";
const callback = site + "/hello-blog/admin/";
const repo = "/repos/kimkm1697/hello-blog";
const contents = repo + "/contents/";
const owner = 46_196_127;
const repositoryId = 1_512_505_623;
const audience = "hello-blog-studio";
const cors = {
	"Access-Control-Allow-Origin": site,
	"Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type, Authorization",
	"Access-Control-Max-Age": "600",
	"Cache-Control": "private, no-store",
	Vary: "Origin",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"Content-Type": "application/json; charset=utf-8",
};
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });
const fail = (message: string, status = 400) => reply({ message }, status);
function github(path: string, token: string, body?: string) {
	return fetch("https://api.github.com" + path, {
		method: body ? "PUT" : "GET",
		redirect: "error",
		signal: AbortSignal.timeout(18_000),
		headers: {
			"User-Agent": "hello-blog-studio",
			Accept: "application/vnd.github+json",
			Authorization: "Bearer " + token,
			"X-GitHub-Api-Version": "2022-11-28",
			...(body ? { "Content-Type": "application/json" } : null),
		},
		body,
	});
}
export function allowed(path: string, method: string) {
	if (!path.startsWith(contents)) {
		return false;
	}
	const rel = path.slice(contents.length);
	if (method === "GET") {
		return /^src\/content\/posts(?:\/[A-Za-z0-9][A-Za-z0-9_-]{0,179}\.md)?\?ref=main$/.test(rel);
	}
	if (method !== "PUT") {
		return false;
	}
	return (
		/^src\/content\/posts\/[A-Za-z0-9][A-Za-z0-9_-]{0,179}\.md$/.test(rel) ||
		/^public\/images\/[A-Za-z0-9][A-Za-z0-9_-]{0,179}\.(?:jpg|jpeg|png|gif|webp|avif)$/.test(rel)
	);
}
// Some clients stream their JSON without Content-Length. Always count the bytes read.
function isRecord(data: unknown): data is {
	code?: unknown;
	verifier?: unknown;
	branch?: unknown;
	content?: unknown;
	message?: unknown;
	sha?: unknown;
} {
	return !!data && typeof data === "object" && !Array.isArray(data);
}
async function readJson(request: Request, limit: number) {
	if (!request.body || Number(request.headers.get("content-length")) > limit) {
		return;
	}
	const reader = request.body.getReader();
	const decoder = new TextDecoder();
	let text = "",
		length = 0;
	while (true) {
		const chunk = await reader.read();
		if (chunk.done) {
			break;
		}
		const value: unknown = chunk.value;
		if (!ArrayBuffer.isView(value)) {
			return;
		}
		length += value.byteLength;
		if (length > limit) {
			await reader.cancel();
			return;
		}
		text += decoder.decode(value, { stream: true });
	}
	try {
		const value: unknown = JSON.parse(text + decoder.decode());
		if (isRecord(value)) {
			return value;
		}
	} catch {
		return;
	}
}
async function login(request: Request) {
	const payload = await readJson(request, 1200);
	if (!payload) {
		return fail("payload");
	}
	const { code, verifier } = payload;
	if (
		typeof code !== "string" ||
		typeof verifier !== "string" ||
		!/^[A-Za-z0-9_-]{10,256}$/.test(code) ||
		!/^[A-Za-z0-9_-]{43,128}$/.test(verifier)
	) {
		return fail("invalid_request");
	}
	const exchanged = await fetch("https://github.com/login/oauth/access_token", {
		method: "POST",
		redirect: "error",
		signal: AbortSignal.timeout(12_000),
		headers: {
			Accept: "application/json",
			"User-Agent": "hello-blog-studio",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			client_id: env.CLIENT_ID,
			client_secret: env.CLIENT_SECRET,
			code,
			code_verifier: verifier,
			redirect_uri: callback,
		}),
	});
	if (!exchanged.ok) {
		return fail("exchange", 401);
	}
	const { access_token: token, expires_in: ttl } = await exchanged.json<{
		access_token?: string;
		expires_in?: number;
	}>();
	if (!token) {
		return fail("exchange", 401);
	}
	const user = await github("/user", token);
	if (!user.ok || (await user.json<{ id: number }>()).id !== owner) {
		return fail("owner", 403);
	}
	const installations = await github("/user/installations", token);
	if (!installations.ok) {
		return fail("installation", 403);
	}
	const { installations: list } = await installations.json<{
		installations: Array<{
			id: number;
			account: { id: number };
			permissions: { contents: string };
			repository_selection: string;
		}>;
	}>();
	const installation = list.find(
		(i) =>
			i.account.id === owner &&
			i.permissions.contents === "write" &&
			i.repository_selection === "selected",
	);
	if (!installation) {
		return fail("installation", 403);
	}
	const repos = await github("/user/installations/" + installation.id + "/repositories", token);
	if (!repos.ok) {
		return fail("installation", 403);
	}
	const available = await repos.json<{
		total_count: number;
		repositories: Array<{ id: number }>;
	}>();
	if (available.total_count !== 1 || available.repositories[0]?.id !== repositoryId) {
		return fail("installation", 403);
	}
	// Never expose a GitHub token, refresh token or app secret to the browser.
	const expiry = Math.floor(Date.now() / 1000) + Math.min(ttl || 28_800, 28_800) - 60;
	const ticket = await new EncryptJWT({ token })
		.setProtectedHeader({ alg: "dir", enc: "A256GCM" })
		.setSubject(String(owner))
		.setAudience(audience)
		.setIssuer(site)
		.setIssuedAt()
		.setExpirationTime(expiry)
		.encrypt(base64url.decode(env.SESSION_KEY));
	return reply({ ticket, expiry });
}
async function session(request: Request) {
	const h = request.headers.get("Authorization");
	if (!h?.startsWith("Bearer ") || h.length > 4096) {
		return;
	}
	try {
		const { payload } = await jwtDecrypt(h.slice(7), base64url.decode(env.SESSION_KEY), {
			keyManagementAlgorithms: ["dir"],
			contentEncryptionAlgorithms: ["A256GCM"],
			subject: String(owner),
			audience,
			issuer: site,
			requiredClaims: ["exp", "iat"],
		});
		return typeof payload.token === "string" ? payload.token : undefined;
	} catch {
		return;
	}
}
async function service(request: Request) {
	const url = new URL(request.url);
	if (request.headers.get("Origin") !== site) {
		return new Response(null, { status: 403 });
	}
	if (request.method === "OPTIONS") {
		return new Response(null, { status: 204, headers: cors });
	}
	if (url.pathname === "/config" && request.method === "GET") {
		return reply({ clientId: env.CLIENT_ID });
	}
	if (url.pathname === "/login" && request.method === "POST") {
		const limited = await env.LOGIN_LIMIT.limit({
			key: request.headers.get("cf-connecting-ip") || "guest",
		});
		if (!limited.success) {
			return fail("rate", 429);
		}
		return login(request);
	}
	const token = await session(request);
	if (!token) {
		return fail("session", 401);
	}
	if (url.pathname === "/logout" && request.method === "POST") {
		const end = await fetch("https://api.github.com/applications/" + env.CLIENT_ID + "/token", {
			method: "DELETE",
			redirect: "error",
			signal: AbortSignal.timeout(10_000),
			headers: {
				"User-Agent": "hello-blog-studio",
				Accept: "application/vnd.github+json",
				"Content-Type": "application/json",
				Authorization: "Basic " + btoa(env.CLIENT_ID + ":" + env.CLIENT_SECRET),
			},
			body: JSON.stringify({ access_token: token }),
		});
		return reply({ ok: end.ok || end.status === 404 });
	}
	const path = url.pathname + url.search;
	if (!allowed(path, request.method)) {
		return fail("path", 403);
	}
	let body: string | undefined;
	if (request.method === "PUT") {
		// Forward only the fixed file type and branch. Never accept arbitrary GitHub API options.
		const image = path.startsWith(contents + "public/images/");
		const data = await readJson(request, image ? 11_200_000 : 1_450_000);
		if (
			!data ||
			data.branch !== "main" ||
			typeof data.message !== "string" ||
			!data.message ||
			data.message.length > 240 ||
			typeof data.content !== "string" ||
			!data.content ||
			(data.sha !== undefined &&
				(image || typeof data.sha !== "string" || !/^[a-f\d]{40}$/i.test(data.sha)))
		) {
			return fail("payload");
		}
		body = JSON.stringify({
			branch: "main",
			content: data.content,
			message: data.message,
			sha: data.sha,
		});
	}
	const result = await github(path, token, body);
	if (!result.ok) {
		return fail("GitHub", result.status);
	}
	return new Response(result.body, { status: result.status, headers: cors });
}
export default {
	async fetch(request: Request): Promise<Response> {
		try {
			return await service(request);
		} catch {
			return fail("upstream", 502);
		}
	},
} satisfies ExportedHandler;

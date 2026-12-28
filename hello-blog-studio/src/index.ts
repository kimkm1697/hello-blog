import { env, exports } from "cloudflare:workers";
import { base64url, EncryptJWT, jwtDecrypt } from "jose";

export { DraftShelf } from "./shelf.ts";
const site = "https://kimkm1697.github.io";
const callback = site + "/hello-blog/admin/";
const repo = "/repos/kimkm1697/hello-blog";
const contents = repo + "/contents/";
const owner = 46_196_127;
const repositoryId = 1_512_505_623;
const audience = "hello-blog-studio";
const handoffAudience = "hello-blog-studio-handoff";
const proofPattern = /^[A-Za-z0-9_-]{43}$/;
const cors = {
	"Access-Control-Allow-Origin": site,
	"Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type, Authorization, X-Studio-Assets",
	"Access-Control-Max-Age": "600",
	"Cache-Control": "private, no-store",
	Vary: "Origin",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"Content-Type": "application/json; charset=utf-8",
};
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });
const fail = (message: string, status = 400) => reply({ message }, status);
function github(path: string, token: string, body?: string, method = body ? "PUT" : "GET") {
	return fetch("https://api.github.com" + path, {
		method,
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
	challenge?: unknown;
	grant?: unknown;
	branch?: unknown;
	content?: unknown;
	message?: unknown;
	sha?: unknown;
	id?: unknown;
	images?: unknown;
	revision?: unknown;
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
async function readTicket(ticket: string, intendedAudience: string) {
	try {
		const { payload } = await jwtDecrypt(ticket, base64url.decode(env.SESSION_KEY), {
			keyManagementAlgorithms: ["dir"],
			contentEncryptionAlgorithms: ["A256GCM"],
			subject: String(owner),
			audience: intendedAudience,
			issuer: site,
			requiredClaims: ["exp", "iat"],
		});
		return payload;
	} catch {
		return;
	}
}
async function session(ticket: string) {
	if (!ticket || ticket.length > 4096) {
		return;
	}
	const payload = await readTicket(ticket, audience);
	if (typeof payload?.token === "string" && typeof payload.exp === "number") {
		return { token: payload.token, expiry: payload.exp };
	}
}

async function verifyOwner(token: string) {
	const check = await github("/user", token);
	if (!check.ok) {
		return fail("verify", check.status === 401 ? 401 : 503);
	}
	if ((await check.json<{ id: number }>()).id !== owner) {
		return fail("owner", 403);
	}
}

async function issueHandoff(request: Request, ticket: string, expiry: number) {
	const body = await readJson(request, 200);
	const challenge = body?.challenge;
	if (typeof challenge !== "string" || !proofPattern.test(challenge)) {
		return fail("payload");
	}

	// The receiving tab keeps the verifier. The channel can only carry this sealed grant.
	const grant = await new EncryptJWT({ ticket, challenge })
		.setProtectedHeader({ alg: "dir", enc: "A256GCM" })
		.setSubject(String(owner))
		.setAudience(handoffAudience)
		.setIssuer(site)
		.setIssuedAt()
		.setExpirationTime(Math.min(expiry, Math.floor(Date.now() / 1000) + 30))
		.encrypt(base64url.decode(env.SESSION_KEY));
	return reply({ grant });
}

async function acceptHandoff(request: Request) {
	const body = await readJson(request, 7000);
	const { grant, verifier } = body ?? {};
	if (typeof grant !== "string" || typeof verifier !== "string" || !proofPattern.test(verifier)) {
		return fail("payload");
	}
	const handoff = await readTicket(grant, handoffAudience);
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
	if (
		typeof handoff?.ticket !== "string" ||
		handoff.challenge !== base64url.encode(new Uint8Array(digest))
	) {
		return fail("session", 401);
	}
	const active = await session(handoff.ticket);
	if (!active) {
		return fail("session", 401);
	}
	const error = await verifyOwner(active.token);
	if (error) {
		return error;
	}
	return reply({ ticket: handoff.ticket, expiry: active.expiry });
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
	if (request.method === "POST" && url.pathname === "/session/accept") {
		const limited = await env.LOGIN_LIMIT.limit({
			key: "handoff:" + (request.headers.get("cf-connecting-ip") || "guest"),
		});
		return limited.success ? acceptHandoff(request) : fail("rate", 429);
	}
	const ticket = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1] || "";
	const active = await session(ticket);
	if (!active) {
		return fail("session", 401);
	}
	const { token } = active;
	if (request.method === "POST" && url.pathname === "/session/handoff") {
		return issueHandoff(request, ticket, active.expiry);
	}
	const checkingSession = url.pathname === "/session" && request.method === "GET";
	if (
		checkingSession ||
		url.pathname === "/drafts" ||
		url.pathname.startsWith("/drafts/") ||
		url.pathname.startsWith("/media/")
	) {
		// Confirm that the GitHub token behind the Studio session is still valid.
		const error = await verifyOwner(token);
		if (error) {
			return error;
		}
		if (checkingSession) {
			return new Response(null, { status: 204, headers: cors });
		}
		return privateFiles(request, url);
	}
	if (request.method === "POST" && url.pathname === "/stage") {
		// Explicit publish only. A blob has no branch path until the combined commit below.
		const data = await readJson(request, 11_200_000);
		if (typeof data?.content !== "string" || !data.content) {
			return fail("image");
		}
		const res = await github(
			repo + "/git/blobs",
			token,
			JSON.stringify({ encoding: "base64", content: data.content }),
			"POST",
		);
		if (!res.ok) {
			return fail("GitHub", res.status);
		}
		return reply({ sha: (await res.json<{ sha: string }>()).sha });
	}
	if (request.method === "POST" && url.pathname === "/publish") {
		return publish(request, token);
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

const mediaPattern = /^private-[a-f0-9-]{36}\.(?:jpg|png|webp|gif|avif)$/;
async function privateFiles(request: Request, url: URL) {
	const shelf = exports.DraftShelf.getByName("github:" + owner);
	const { method } = request;
	if (url.pathname === "/drafts" && method === "GET") {
		return reply(await shelf.list());
	}
	const [, group, id, extra] = url.pathname.split("/");
	const media = group === "media";
	if (
		extra !== undefined ||
		!id ||
		!(media ? mediaPattern : /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,179}$/).test(id)
	) {
		return fail("path", 404);
	}
	const name = group + "/" + id;
	if (method === "GET") {
		const file = await shelf.read(name);
		if (!file) {
			return fail("missing", 404);
		}
		return new Response(file.data, {
			headers: {
				...cors,
				"Content-Type": "application/octet-stream",
				"X-Revision": String(file.rev),
				"Access-Control-Expose-Headers": "X-Revision",
			},
		});
	}
	if (method !== "PUT") {
		return fail("method", 405);
	}
	const base = url.searchParams.get("base"),
		op = url.searchParams.get("op") || "";
	if (
		base === null ||
		!/^\d{1,10}$/.test(base) ||
		!/^[-a-f0-9]{36}$/.test(op) ||
		(media && base !== "0")
	) {
		return fail("revision");
	}
	const refs = (request.headers.get("X-Studio-Assets") || "").split(",").filter(Boolean);
	if (refs.length > 150 || refs.some((v) => !mediaPattern.test(v)) || (media && refs.length)) {
		return fail("assets");
	}
	const size = Number(request.headers.get("content-length"));
	const limit = media ? 8_388_640 : 4_194_304;
	if (size > limit) {
		return fail("size", 413);
	}
	const bytes = await request.arrayBuffer();
	if (bytes.byteLength > limit) {
		return fail("size", 413);
	}
	const deleted = !media && url.searchParams.get("delete") === "yes";
	if (deleted ? bytes.byteLength !== 0 || refs.length > 0 : bytes.byteLength < 28) {
		return fail("size", 400);
	}
	const result = await shelf.write(name, Number(base), op, bytes, refs);
	return reply(result, result.status);
}

// Publish an article and its selected media in a single, non-forced update of main.
// Never take a repository, git ref, source path, or arbitrary tree entry from a client.
async function publish(request: Request, token: string) {
	const data = await readJson(request, 1_520_000);
	if (
		!data ||
		typeof data.id !== "string" ||
		!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,179}$/.test(data.id) ||
		typeof data.message !== "string" ||
		!data.message ||
		data.message.length > 240 ||
		typeof data.content !== "string" ||
		!data.content ||
		!Array.isArray(data.images) ||
		data.images.length > 150 ||
		(data.sha !== null && (typeof data.sha !== "string" || !/^[0-9a-f]{40}$/.test(data.sha)))
	) {
		return fail("payload");
	}
	const rel = "src/content/posts/" + data.id + ".md";
	const tree: Array<{ path: string; mode: string; type: string; sha: string }> = [];
	for (const item of data.images) {
		if (typeof item !== "string") {
			return fail("image");
		}
		const match = /^(photo-[a-f0-9-]{36}\.(?:jpg|png|webp|gif|avif)):([0-9a-f]{40})$/.exec(item);
		if (!match) {
			return fail("image");
		}
		tree.push({ path: "public/images/" + match[1], mode: "100644", type: "blob", sha: match[2] });
	}
	const shelf = exports.DraftShelf.getByName("github:" + owner);
	if ((await shelf.revision("drafts/" + data.id)) !== data.revision) {
		return fail("revision", 409);
	}
	if (tree.length === 0) {
		// GitHub checks the file version and commits the new contents in the same request.
		const saved = await github(
			contents + rel,
			token,
			JSON.stringify({
				branch: "main",
				content: data.content,
				message: data.message,
				sha: data.sha ?? undefined,
			}),
		);
		if (!saved.ok) {
			// A create racing with another create gets a validation error for the missing SHA.
			if (saved.status === 422 && data.sha === null && /\bsha\b/i.test(await saved.text())) {
				return fail("changed", 409);
			}
			if (saved.status === 409 || (saved.status === 404 && data.sha !== null)) {
				return fail("changed", 409);
			}
			return fail("GitHub", saved.status);
		}
		const { content, commit } = await saved.json<{
			content: { sha: string };
			commit: { sha: string };
		}>();
		return reply({ content: { sha: content.sha }, commit: { sha: commit.sha } });
	}
	const head = await github(repo + "/git/ref/heads/main", token);
	if (!head.ok) {
		return fail("head", head.status);
	}
	const parent = (await head.json<{ object: { sha: string } }>()).object.sha;
	const current = await github(contents + rel + "?ref=" + parent, token);
	if (current.status !== 404 && !current.ok) {
		return fail("existing", current.status);
	}
	if ((current.ok ? (await current.json<{ sha: string }>()).sha : null) !== data.sha) {
		return fail("changed", 409);
	}
	const commit = await github(repo + "/git/commits/" + parent, token);
	if (!commit.ok) {
		return fail("commit", commit.status);
	}
	const baseTree = (await commit.json<{ tree: { sha: string } }>()).tree.sha;
	const create = async (path: string, record: object) => {
		const result = await github(repo + "/git/" + path, token, JSON.stringify(record), "POST");
		if (!result.ok) {
			throw new Error("GitHub write failed");
		}
		return (await result.json<{ sha: string }>()).sha;
	};
	const sha = await create("blobs", { content: data.content, encoding: "base64" });
	tree.push({ path: rel, mode: "100644", type: "blob", sha });
	const root = await create("trees", { base_tree: baseTree, tree });
	const next = await create("commits", { tree: root, message: data.message, parents: [parent] });
	if ((await shelf.revision("drafts/" + data.id)) !== data.revision) {
		return fail("revision", 409);
	}
	const updated = await github(
		repo + "/git/refs/heads/main",
		token,
		JSON.stringify({ sha: next, force: false }),
		"PATCH",
	);
	return updated.ok
		? reply({ content: { sha }, commit: { sha: next } })
		: fail("update", updated.status);
}

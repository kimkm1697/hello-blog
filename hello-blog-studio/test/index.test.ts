import { env, exports } from "cloudflare:workers";
import { base64url } from "jose";
import { it, expect, vi } from "vite-plus/test";
import worker, { allowed } from "../src/index.ts";
const path = "/repos/kimkm1697/hello-blog/contents/";
it("only allows main post and image paths", () => {
	expect(allowed(path + "src/content/posts/abc.md?ref=main", "GET")).toBe(true);
	expect(allowed(path + "src/content/posts/abc.md", "PUT")).toBe(true);
	expect(allowed(path + "public/images/abc-9.jpg", "PUT")).toBe(true);
	for (const suffix of [
		"src/content/posts/abc.md?ref=dev",
		"src/content/posts/../config.js",
		".github/workflows/demo.yml",
		"public/images/demo.svg",
		"src/content/posts/%2e%2e%2fx.md",
	]) {
		expect(allowed(path + suffix, "PUT")).toBe(false);
		expect(allowed(path + suffix, "GET")).toBe(false);
	}
	expect(allowed(path + "src/content/posts/abc.md", "DELETE")).toBe(false);
});
it("blocks requests without a trusted origin and valid Studio session", async () => {
	for (const [origin, status] of [
		["https://elsewhere.org", 403],
		["https://kimkm1697.github.io", 401],
	] as const) {
		const res = await exports.default.fetch(
			"https://example.org" + path + "src/content/posts?ref=main",
			{ headers: { origin } },
		);
		expect(res.status).toBe(status);
		expect(await res.text()).not.toContain("access_token");
	}
});

it("accepts only a single-repository owner session, then scopes a write and revokes access", async () => {
	const origin = "https://kimkm1697.github.io";
	const token = "mock-access";
	let id = 1;
	let count = 1;
	let revoked = false;
	let forwarded: unknown;
	let textSha: string | null = null;
	const gitWrites: Array<string> = [];
	const testEnv = {
		CLIENT_ID: "unit",
		CLIENT_SECRET: "mock-secret",
		SESSION_KEY: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
	};
	const old = {
		CLIENT_ID: env.CLIENT_ID,
		CLIENT_SECRET: env.CLIENT_SECRET,
		SESSION_KEY: env.SESSION_KEY,
	};
	Object.assign(env, testEnv);
	const mock = vi.spyOn(globalThis, "fetch").mockImplementation((input, opts) => {
		const url = new URL(String(input));
		let response: unknown;
		if (url.pathname === "/login/oauth/access_token") {
			response = { access_token: token, expires_in: 28_800 };
		} else if (url.pathname === "/user") {
			if (revoked) {
				return Promise.resolve(new Response(null, { status: 401 }));
			}
			response = { id };
		} else if (url.pathname === "/user/installations") {
			response = {
				installations: [
					{
						id: 2,
						account: { id },
						permissions: { contents: "write" },
						repository_selection: "selected",
					},
				],
			};
		} else if (url.pathname === "/user/installations/2/repositories") {
			response = { total_count: count, repositories: [{ id: 1_512_505_623 }] };
		} else if (url.pathname.includes("/git/")) {
			if (opts?.body) {
				gitWrites.push(url.pathname + " " + String(opts.body));
			}
			response = { object: { sha: "parent" }, tree: { sha: "base" }, sha: "a".repeat(40) };
		} else if (url.pathname === path + "src/content/posts/new.md") {
			return Promise.resolve(new Response(null, { status: 404 }));
		} else if (url.pathname === path + "src/content/posts/text.md" && opts?.method === "PUT") {
			const body: unknown = JSON.parse(String(opts.body));
			const supplied = body && typeof body === "object" && "sha" in body ? body.sha : null;
			if (textSha && !supplied) {
				return Promise.resolve(
					Response.json({ message: '"sha" was not supplied' }, { status: 422 }),
				);
			}
			if (supplied !== textSha) {
				return Promise.resolve(new Response(null, { status: 409 }));
			}
			textSha = textSha ? "b".repeat(40) : "a".repeat(40);
			response = { content: { sha: textSha }, commit: { sha: "d".repeat(40) } };
		} else if (url.pathname === "/applications/unit/token") {
			revoked = true;
			response = {};
		} else if (url.pathname === path + "src/content/posts/post.md" && opts?.method === "PUT") {
			forwarded = JSON.parse(String(opts.body));
			response = { content: { sha: "posted" } };
		} else {
			throw new Error("Unexpected mock URL");
		}
		return Promise.resolve(Response.json(response));
	});
	try {
		const signIn = () =>
			worker.fetch(
				new Request("https://example.com/login", {
					method: "POST",
					headers: { origin },
					body: JSON.stringify({ code: "example-code", verifier: "X".repeat(43) }),
				}),
			);
		expect((await signIn()).status).toBe(403);
		id = 46_196_127;
		count = 2;
		expect((await signIn()).status).toBe(403);
		count = 1;
		const signed = await signIn();
		expect(signed.status).toBe(200);
		const data = await signed.json<{ ticket: string; expiry: number }>();
		expect(JSON.stringify(data)).not.toContain(token);
		const headers = { origin, Authorization: "Bearer " + data.ticket };
		const statusUrl = "https://example.com/session";
		const verified = await worker.fetch(new Request(statusUrl, { headers }));
		expect(verified.status).toBe(204);
		expect(await verified.text()).toBe("");
		expect((await worker.fetch(new Request(statusUrl, { headers: { origin } }))).status).toBe(401);
		const verifier = "V".repeat(43);
		const challenge = base64url.encode(
			new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
		);
		const issue = (authorized: boolean) =>
			worker.fetch(
				new Request(statusUrl + "/handoff", {
					method: "POST",
					headers: authorized ? headers : { origin },
					body: JSON.stringify({ challenge }),
				}),
			);
		expect((await issue(false)).status).toBe(401);
		const issued = await issue(true);
		expect(issued.status).toBe(200);
		const { grant } = await issued.json<{ grant: string }>();
		expect(grant).not.toContain(data.ticket);
		const accept = (proof: string, requestOrigin = origin) =>
			worker.fetch(
				new Request(statusUrl + "/accept", {
					method: "POST",
					headers: { origin: requestOrigin },
					body: JSON.stringify({ grant, verifier: proof }),
				}),
			);
		expect((await accept("X".repeat(43))).status).toBe(401);
		expect((await accept(verifier, "https://elsewhere.org")).status).toBe(403);
		expect(
			(
				await worker.fetch(
					new Request(statusUrl, {
						headers: { origin, Authorization: "Bearer " + grant },
					}),
				)
			).status,
		).toBe(401);
		const accepted = await accept(verifier);
		expect(accepted.status).toBe(200);
		expect(await accepted.json()).toEqual(data);
		const index = await worker.fetch(new Request("https://example.com/drafts", { headers }));
		expect(index.status).toBe(200);
		expect(index.headers.get("Cache-Control")).toContain("no-store");
		id = 1;
		expect((await worker.fetch(new Request(statusUrl, { headers }))).status).toBe(403);
		expect(
			(await worker.fetch(new Request("https://example.com/drafts", { headers }))).status,
		).toBe(403);
		id = 46_196_127;
		expect(
			(await worker.fetch(new Request("https://example.com/drafts", { headers: { origin } })))
				.status,
		).toBe(401);
		const url = "https://example.com/drafts/integration";
		const op = crypto.randomUUID();
		const img = "private-" + crypto.randomUUID() + ".webp";
		const bytes = new Uint8Array(65).fill(17);
		const save = (path: string, extra = {}) =>
			worker.fetch(
				new Request("https://example.com/" + path + "?base=0&op=" + op, {
					method: "PUT",
					headers: { ...headers, ...extra },
					body: bytes,
				}),
			);
		expect((await save("media/" + img)).status).toBe(200);
		expect((await save("drafts/integration", { "X-Studio-Assets": img })).status).toBe(200);
		const load = await worker.fetch(new Request(url, { headers }));
		expect(load.headers.get("X-Revision")).toBe("1");
		expect(new Uint8Array(await load.arrayBuffer())).toEqual(bytes);
		expect(
			(
				await worker.fetch(
					new Request(url + "?delete=yes&base=1&op=" + crypto.randomUUID(), {
						method: "PUT",
						headers,
					}),
				)
			).status,
		).toBe(200);
		expect((await worker.fetch(new Request(url, { headers }))).status).toBe(404);
		const publish = (revision: number, id: string, sha: string | null, images: Array<string>) =>
			worker.fetch(
				new Request("https://example.com/publish", {
					method: "POST",
					headers,
					body: JSON.stringify({
						id,
						sha,
						revision,
						message: "Publish",
						content: "YQ==",
						images,
					}),
				}),
			);
		const images = ["photo-" + crypto.randomUUID() + ".jpg:" + "c".repeat(40)];
		mock.mockClear();
		expect((await publish(1, "new", null, images)).status).toBe(409);
		expect((await publish(1, "text", null, [])).status).toBe(409);
		expect(mock).not.toHaveBeenCalled();
		expect(await (await publish(0, "new", null, images)).json()).toEqual({
			content: { sha: "a".repeat(40) },
			commit: { sha: "a".repeat(40) },
		});
		expect(mock).toHaveBeenCalledTimes(7);
		expect(gitWrites).toHaveLength(4);
		expect(gitWrites[1]).toContain("public/images/photo-");
		expect(gitWrites[1]).toContain("src/content/posts/new.md");
		expect(gitWrites[3]).toContain('"force":false');
		const saveText = async (sha: string | null) => {
			mock.mockClear();
			const result = await publish(0, "text", sha, []);
			expect(mock).toHaveBeenCalledTimes(1);
			const [url, options] = mock.mock.calls[0];
			expect(url).toBe("https://api.github.com" + path + "src/content/posts/text.md");
			expect(options?.method).toBe("PUT");
			expect(JSON.parse(String(options?.body))).toStrictEqual({
				branch: "main",
				message: "Publish",
				content: "YQ==",
				...(sha ? { sha } : null),
			});
			return result;
		};
		expect(await (await saveText(null)).json()).toEqual({
			content: { sha: "a".repeat(40) },
			commit: { sha: "d".repeat(40) },
		});
		expect((await saveText(null)).status).toBe(409);
		expect(await (await saveText("a".repeat(40))).json()).toEqual({
			content: { sha: "b".repeat(40) },
			commit: { sha: "d".repeat(40) },
		});
		expect((await saveText("a".repeat(40))).status).toBe(409);
		expect(textSha).toBe("b".repeat(40));
		const put = (branch: string) =>
			worker.fetch(
				new Request("https://example.com" + path + "src/content/posts/post.md", {
					method: "PUT",
					headers,
					body: JSON.stringify({ branch, author: "forged", content: "YQ==", message: "Publish" }),
				}),
			);
		expect((await put("dev")).status).toBe(400);
		expect((await put("main")).status).toBe(200);
		expect(forwarded).toEqual({ branch: "main", content: "YQ==", message: "Publish" });
		const ended = await worker.fetch(
			new Request("https://example.com/logout", { method: "POST", headers }),
		);
		expect(await ended.json()).toEqual({ ok: true });
		expect(mock.mock.lastCall?.[1]?.method).toBe("DELETE");
		expect((await worker.fetch(new Request(statusUrl, { headers }))).status).toBe(401);
		expect((await accept(verifier)).status).toBe(401);
	} finally {
		mock.mockRestore();
		Object.assign(env, old);
	}
});
it("keeps each author's SQLite shelf private and rejects stale writes and stale deletions", async () => {
	const a = exports.DraftShelf.getByName("author-A"),
		b = exports.DraftShelf.getByName("author-B");
	const bytes = new Uint8Array(750_000).fill(27).buffer;
	const first = await a.write("drafts/one", 0, "one", bytes, []);
	expect(first.status).toBe(200);
	expect((await a.write("drafts/one", 0, "one", bytes, [])).rev).toBe(1);
	expect((await a.write("drafts/one", 0, "two", bytes, [])).status).toBe(409);
	expect((await a.read("drafts/one"))?.data.byteLength).toBe(750_000);
	expect((await b.list()).items).toHaveLength(0);
	expect((await b.list()).key).not.toBe((await a.list()).key);
	const updates = await Promise.all(
		["A", "B"].map((op) => a.write("drafts/one", 1, op, bytes, [])),
	);
	expect(updates.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([200, 409]);
	expect((await a.write("drafts/one", 1, "del", new ArrayBuffer(0), [])).status).toBe(409);
	expect((await a.write("drafts/one", 2, "del", new ArrayBuffer(0), [])).status).toBe(200);
	expect(await a.read("drafts/one")).toBeNull();
	expect((await a.write("drafts/one", 0, "stale", bytes, [])).status).toBe(409);
	expect((await a.list()).items[0].removed).toBe(1);
});

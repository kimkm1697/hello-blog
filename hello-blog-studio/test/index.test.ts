import { env, exports } from "cloudflare:workers";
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
	let forwarded: unknown;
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
		} else if (url.pathname === "/applications/unit/token") {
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
		const data = await signed.json<{ ticket: string }>();
		expect(JSON.stringify(data)).not.toContain(token);
		const headers = { origin, Authorization: "Bearer " + data.ticket };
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
	} finally {
		mock.mockRestore();
		Object.assign(env, old);
	}
});

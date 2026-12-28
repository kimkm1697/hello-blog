import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "hello-blog-studio",
		compatibilityDate: "2026-12-28",
		entrypoint,
		exports: { DraftShelf: exports.durableObject({ storage: "sqlite" }) },
		workersDev: true,
		previewUrls: false,
		// No OAuth request or content trace collection.
		observability: { enabled: false, logs: { enabled: false }, traces: { enabled: false } },
		env: {
			CLIENT_ID: bindings.secret(),
			CLIENT_SECRET: bindings.secret(),
			SESSION_KEY: bindings.secret(),
			LOGIN_LIMIT: bindings.rateLimit({ namespace: "16971228", simple: { limit: 15, period: 60 } }),
		},
	},
});

import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "hello-blog-cards",
		compatibilityDate: "2026-12-27",
		entrypoint,
		workersDev: true,
		previewUrls: false,
		observability: {
			enabled: true,
			logs: { enabled: true, headSamplingRate: 0.01 },
			// Do not record outgoing article URLs in traces.
			traces: { enabled: false },
		},
		env: {
			LIMIT: bindings.rateLimit({ namespace: "16971227", simple: { limit: 40, period: 60 } }),
		},
	},
});

import { safeMarkdown, linkCards } from './src/lib/markdown-plugins.js';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://kimkm1697.github.io',
  base: '/hello-blog',
  output: 'static',
  markdown: { remarkPlugins: [safeMarkdown], rehypePlugins: [linkCards] },
  vite: {
    build: { rollupOptions: { output: {
      manualChunks(id) {
        if (id.includes('/node_modules/prosemirror-')) return 'studio-editor';
      }
    } } }
  },
});

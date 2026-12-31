import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { BRAND } from './src/shared/brand.ts';

// The app lives under /app; dev requests to the API and agent endpoints go to the server.
const BACKEND = 'http://localhost:3400';

export default defineConfig({
  root: 'src/web',
  base: '/app/',
  plugins: [
    react(),
    // Name, favicon and theme colour of index.html come from shared/brand.ts.
    { name: 'brand', transformIndexHtml: (html) => html.replaceAll('%BRAND_NAME%', BRAND.name).replaceAll('%BRAND_THEME%', BRAND.themeColor).replaceAll('%BRAND_THEME_DARK%', BRAND.themeColorDark).replaceAll('%BRAND_FAVICON%', BRAND.favicon) },
  ],
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
    rollupOptions: {
      // The landing page's stylesheet (src/landing) is built on the same tokens and fonts, under a fixed
      // name the static landing HTML can link: /app/assets/landing.css.
      input: { main: fileURLToPath(new URL('./src/web/index.html', import.meta.url)), landing: fileURLToPath(new URL('./src/landing/landing.css', import.meta.url)) },
      output: { assetFileNames: (a) => (a.names?.includes('landing.css') ? 'assets/landing.css' : 'assets/[name]-[hash][extname]') },
    },
  },
  server: { port: 5173, proxy: { '/api': BACKEND, '/mcp': BACKEND, '/oauth': BACKEND, '/.well-known': BACKEND } },
});

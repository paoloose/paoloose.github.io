import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://paoloose.site',
  server: { host: '0.0.0.0' },
  // zero-specificity scoped styles, so each theme's CSS can restyle the shared widgets
  scopedStyleStrategy: 'where',
});

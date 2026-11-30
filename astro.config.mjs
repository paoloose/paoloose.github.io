import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';

export default defineConfig({
  site: 'https://paoloose.site',
  server: { host: '0.0.0.0' },
  integrations: [mdx()],
  markdown: {
    // tokens are colored with CSS variables (src/styles/prose.css), so code follows the light/dark theme
    shikiConfig: { theme: 'css-variables' },
  },
  // zero-specificity scoped styles: page styles can adjust a component without fighting it
  scopedStyleStrategy: 'where',
});

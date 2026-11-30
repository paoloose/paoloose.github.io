// npm run new "Post title" -> src/content/blog/<slug>/index.mdx, a draft. Then open /blog/<slug>/ in `npm run dev`.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const title = process.argv.slice(2).join(' ').trim();
if (!title) { console.error('usage: npm run new "Post title"'); process.exit(1); }
const slug = title.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const dir = `src/content/blog/${slug}`;
if (existsSync(dir)) { console.error(`${dir} already exists`); process.exit(1); }
mkdirSync(dir, { recursive: true });
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
writeFileSync(`${dir}/index.mdx`, `---
title: ${JSON.stringify(title)}
summary: ""
date: ${today}
tags: []
draft: true
---

First paragraph.

<Fact>
  Something fun.
</Fact>
`);
console.log(`${dir}/index.mdx\nhttp://localhost:4321/blog/${slug}/ (draft: only in npm run dev until you remove draft: true)`);

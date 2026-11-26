import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

// Blog posts: markdown files in src/content/blog/. Empty for now.
const blog = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    description: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { blog };

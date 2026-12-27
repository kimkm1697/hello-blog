import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { categoryIds, bookGenreIds } from './lib/categories';

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    description: z.string().default(''),
    thumbnail: z.string().optional(),
    thumbnailAlt: z.string().optional(),
    shareDescription: z.string().optional(),
    date: z.coerce.date(),
    category: z.enum(categoryIds),
    draft: z.boolean().default(false),
    tags: z.array(z.string()).default([]),
    kind: z.enum(['article', 'review', 'reading-log']).default('article'),
    bookTitle: z.string().optional(),
    bookAuthor: z.string().optional(),
    bookGenre: z.enum(bookGenreIds).default('other'),
    bookCover: z.string().optional(),
    parent: z.string().optional(),
    progress: z.string().optional(),
  }),
});

export const collections = { posts };

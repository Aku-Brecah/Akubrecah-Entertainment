import { describe, it, expect, vi, afterEach } from 'vitest';
import prisma from '@/lib/prisma';
import {
  getPublishedArticles,
  getArticleBySlug,
  ensureFallbackArticlesSeeded,
} from '@/lib/cms';

describe('Articles Publish / Disable State Regression', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('excludes disabled articles (including flagship fallback slugs) from getPublishedArticles', async () => {
    const disabledSlug = 'kra-pin-retrieval-online-using-id-number-itax-login-guide';
    const findManySpy = vi.spyOn(prisma.article, 'findMany').mockResolvedValue([
      {
        id: 'art-disabled-1',
        slug: disabledSlug,
        title: 'Disabled Guide',
        excerpt: 'Disabled excerpt',
        content: 'Disabled content',
        category: 'GovTech',
        tags: ['kra'],
        featuredImage: null,
        authorName: 'Akubrecah',
        readingTimeMinutes: 5,
        isPublished: false,
        publishedAt: new Date('2026-11-14T18:00:00.000Z'),
        seoTitle: null,
        seoDescription: null,
        canonicalUrl: null,
        createdAt: new Date('2026-11-14T18:00:00.000Z'),
        updatedAt: new Date('2026-11-14T18:00:00.000Z'),
      },
      {
        id: 'art-live-2',
        slug: 'active-engineering-post',
        title: 'Active Post',
        excerpt: 'Active excerpt',
        content: 'Active content',
        category: 'Engineering',
        tags: ['nextjs'],
        featuredImage: null,
        authorName: 'Akubrecah',
        readingTimeMinutes: 4,
        isPublished: true,
        publishedAt: new Date('2026-11-15T10:00:00.000Z'),
        seoTitle: null,
        seoDescription: null,
        canonicalUrl: null,
        createdAt: new Date('2026-11-15T10:00:00.000Z'),
        updatedAt: new Date('2026-11-15T10:00:00.000Z'),
      },
    ]);

    const published = await getPublishedArticles();
    expect(findManySpy).toHaveBeenCalledTimes(1);
    expect(published.map((a) => a.slug)).toEqual(['active-engineering-post']);
    expect(published.some((a) => a.slug === disabledSlug)).toBe(false);
  });

  it('returns an empty list when all DB articles are disabled instead of re-injecting fallbacks', async () => {
    vi.spyOn(prisma.article, 'findMany').mockResolvedValue([
      {
        id: 'art-only-disabled',
        slug: 'kra-pin-retrieval-online-using-id-number-itax-login-guide',
        title: 'Disabled Only Article',
        excerpt: 'Disabled',
        content: 'Disabled',
        category: 'GovTech',
        tags: [],
        featuredImage: null,
        authorName: 'Akubrecah',
        readingTimeMinutes: 3,
        isPublished: false,
        publishedAt: new Date('2026-11-14T18:00:00.000Z'),
        seoTitle: null,
        seoDescription: null,
        canonicalUrl: null,
        createdAt: new Date('2026-11-14T18:00:00.000Z'),
        updatedAt: new Date('2026-11-14T18:00:00.000Z'),
      },
    ]);

    const published = await getPublishedArticles();
    expect(published).toEqual([]);
  });

  it('returns null from getArticleBySlug when article is disabled in DB', async () => {
    vi.spyOn(prisma.article, 'findUnique').mockResolvedValue({
      id: 'art-disabled-slug',
      slug: 'kra-pin-retrieval-online-using-id-number-itax-login-guide',
      title: 'Disabled',
      excerpt: 'Disabled',
      content: 'Disabled',
      category: 'GovTech',
      tags: [],
      featuredImage: null,
      authorName: 'Akubrecah',
      readingTimeMinutes: 3,
      isPublished: false,
      publishedAt: new Date('2026-11-14T18:00:00.000Z'),
      seoTitle: null,
      seoDescription: null,
      canonicalUrl: null,
      createdAt: new Date('2026-11-14T18:00:00.000Z'),
      updatedAt: new Date('2026-11-14T18:00:00.000Z'),
    });

    const article = await getArticleBySlug('kra-pin-retrieval-online-using-id-number-itax-login-guide');
    expect(article).toBeNull();
  });

  it('never overwrites isPublished back to true during fallback seeding', async () => {
    vi.spyOn(prisma.article, 'findMany').mockResolvedValue([] as any);
    const upsertSpy = vi.spyOn(prisma.article, 'upsert').mockResolvedValue({} as any);

    await ensureFallbackArticlesSeeded(true);

    expect(upsertSpy).toHaveBeenCalled();
    for (const call of upsertSpy.mock.calls) {
      const arg = call[0] as { update?: Record<string, unknown> };
      expect(arg.update?.isPublished).toBeUndefined();
    }
  });
});

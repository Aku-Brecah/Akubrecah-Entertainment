import Link from 'next/link';
import { Metadata } from 'next';
import { getPublishedArticles } from '@/lib/cms';
import { BookOpen, Clock, ArrowRight, Tag, Sparkles, Calendar } from 'lucide-react';
import { BreadcrumbSchema } from '@/components/seo/site-schema';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Engineering Articles, KRA Guides & Technical Tutorials',
  description: 'Step-by-step guides on KRA PIN retrieval online using National ID, KRA iTax portal login, software architecture, mobility platforms, and GovTech compliance automation by Akubrecah Technologies.',
  keywords: [
    'retrieve kra pin',
    'KRA PIN Retrieval using ID number',
    'KRA PIN Retrieval online',
    'KRA iTax portal Login',
    'KRA PIN Certificate download',
    'KRA PIN forgot password',
    'Software Architecture Kenya',
  ],
  alternates: {
    canonical: 'https://akubrecah.com/articles',
  },
  openGraph: {
    title: 'Engineering Articles, KRA Guides & Technical Tutorials | Akubrecah Technologies',
    description: 'Guides on KRA PIN retrieval using ID number, iTax portal login, distributed systems, and statutory compliance automation.',
    url: 'https://akubrecah.com/articles',
    type: 'website',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'Akubrecah Engineering Articles & KRA Guides',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Engineering Articles, KRA Guides & Technical Tutorials | Akubrecah',
    description: 'Guides on KRA PIN retrieval online, KRA iTax portal login, and statutory compliance automation.',
    images: ['/og-image.jpg'],
  },
};

export default async function ArticlesPage({
  searchParams,
}: {
  searchParams?: Promise<{ q?: string }>;
}) {
  const resolvedParams = searchParams ? await searchParams : {};
  const query = (resolvedParams?.q || '').trim().toLowerCase();
  const allArticles = await getPublishedArticles().catch(() => []);
  const articles = query
    ? allArticles.filter(
        (a) =>
          a.title.toLowerCase().includes(query) ||
          a.excerpt.toLowerCase().includes(query) ||
          a.category.toLowerCase().includes(query) ||
          (a.tags || []).some((t: string) => t.toLowerCase().includes(query))
      )
    : allArticles;

  return (
    <div className="min-h-screen bg-background text-on-background">
      <BreadcrumbSchema
        items={[
          { name: 'Home', url: 'https://akubrecah.com' },
          { name: 'Technical Writing', url: 'https://akubrecah.com/articles' },
        ]}
      />
      {/* Header */}
      <div className="bg-surface-container-lowest border-b border-outline-variant relative overflow-hidden">
        <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 py-8 md:py-10 space-y-5 relative z-10">
          <nav className="flex items-center gap-2 text-xs text-on-surface-variant font-medium">
            <Link href="/" className="hover:text-primary transition-colors">Home</Link>
            <span>/</span>
            <span className="text-on-surface font-semibold">Technical Writing</span>
          </nav>
          <div className="max-w-5xl space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/25 text-xs font-black text-primary uppercase tracking-widest shadow-xs">
              <BookOpen className="w-3.5 h-3.5" />
              Engineering Field Notes & Product Specs
            </div>
            <h1 className="text-4xl sm:text-5xl md:text-6xl font-black text-on-surface tracking-tight leading-tight">
              Engineering Articles &amp; <span className="text-primary">KRA Guides.</span>
            </h1>
            <p className="text-base sm:text-lg text-on-surface-variant max-w-4xl leading-relaxed">
              Field-tested architectural patterns, Kenya Revenue Authority (KRA) regulatory workflows, Safaricom Daraja M-Pesa integrations, and high-concurrency systems design.
            </p>
          </div>
        </div>
      </div>

      {/* Articles Feed */}
      <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 py-6 md:py-10 space-y-6">
        <div className="space-y-6">
          {articles.length === 0 ? (
            <div className="p-10 rounded-3xl bg-surface-container-lowest border border-outline-variant text-center space-y-3">
              <p className="text-sm font-bold text-on-surface">
                {query ? `No articles matched "${resolvedParams?.q}".` : 'No technical articles published yet.'}
              </p>
              {query && (
                <Link href="/articles" className="text-xs font-bold text-primary hover:underline">
                  Clear search filter
                </Link>
              )}
            </div>
          ) : articles.map((article) => (
            <article
              key={article.id}
              className="p-6 sm:p-8 rounded-3xl bg-surface-container-lowest border border-outline-variant hover:border-primary/40 transition-all shadow-soft group"
            >
              <div className="flex flex-col md:flex-row gap-6 items-start">
                {article.featuredImage && (
                  <div className="w-full md:w-56 h-44 shrink-0 rounded-2xl overflow-hidden border border-outline-variant bg-surface-container">
                    <img
                      src={article.featuredImage}
                      alt={article.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                )}

                <div className="space-y-3 flex-1 min-w-0">
                  <div className="flex items-center gap-3 text-xs text-on-surface-variant flex-wrap">
                    <span className="px-3 py-1 rounded-full font-bold bg-primary/10 text-primary border border-primary/20">
                      {article.category}
                    </span>
                    <span className="flex items-center gap-1 font-mono">
                      <Clock className="w-3.5 h-3.5" />
                      {article.readingTimeMinutes} min read
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {new Date(article.publishedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}
                    </span>
                  </div>

                  <h2 className="text-2xl sm:text-3xl font-black text-on-surface group-hover:text-primary transition-colors tracking-tight">
                    <Link href={`/articles/${article.slug}`}>
                      {article.title}
                    </Link>
                  </h2>

                  <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed line-clamp-3">
                    {article.excerpt}
                  </p>

                  <div className="flex items-center justify-between pt-4 border-t border-outline-variant/60 flex-wrap gap-3">
                    <div className="flex flex-wrap gap-1.5">
                      {article.tags.map((tag: string) => (
                        <span key={tag} className="text-xs font-mono text-on-surface-variant bg-surface-container px-2.5 py-0.5 rounded-lg border border-outline-variant/60">
                          #{tag}
                        </span>
                      ))}
                    </div>

                    <Link
                      href={`/articles/${article.slug}`}
                      className="inline-flex items-center gap-1 text-xs font-black text-primary hover:text-primary/80 transition-colors uppercase tracking-wider"
                    >
                      Read Full Article <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

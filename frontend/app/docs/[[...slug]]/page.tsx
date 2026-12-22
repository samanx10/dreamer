import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { docsManifest, getDocBySlug } from "@/lib/docs/docs-manifest";
import { getDocSourceText } from "@/lib/docs/docs-content";
import { extractHeadings } from "@/lib/docs/docs-headings";
import { extractDocDescription } from "@/lib/docs/docs-excerpt";
import { SITE_URL } from "@/lib/site";
import { DocsMarkdown } from "@/components/docs/DocsMarkdown";
import { OnThisPage } from "@/components/docs/OnThisPage";
import { CopyPageButton } from "@/components/docs/CopyPageButton";
import { Progress } from "@/components/docs/Progress";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

export function generateStaticParams() {
  return docsManifest.map((doc) => ({
    slug: doc.slug ? doc.slug.split("/") : [],
  }));
}

// Every doc page used to silently inherit the root layout's site-wide
// title/description — fine for the homepage, but it meant every single doc
// page (a dozen-plus URLs) showed up in search results and link previews
// with the exact same title, which both search engines and AI crawlers
// read as duplicate/low-quality content. Each page now gets its own title
// (from docsManifest, already the display name in the sidebar) and its own
// description (the doc's own first paragraph, via extractDocDescription).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const currentSlug = slug?.join("/") ?? "";
  const entry = getDocBySlug(currentSlug);
  if (!entry) return {};

  const description = extractDocDescription(getDocSourceText(entry)) ?? undefined;
  const url = entry.slug ? `${SITE_URL}/docs/${entry.slug}` : `${SITE_URL}/docs`;

  return {
    title: entry.slug ? `${entry.title} · Docs` : "Docs",
    description,
    alternates: { canonical: url },
    openGraph: { title: `${entry.title} | Dreamer Docs`, description, url, type: "article" },
    twitter: { card: "summary", title: `${entry.title} | Dreamer Docs`, description },
  };
}

export default async function DocsPage({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  const { slug } = await params;
  const currentSlug = slug?.join("/") ?? "";

  const entry = getDocBySlug(currentSlug);
  if (!entry) notFound();

  const source = getDocSourceText(entry);
  const headings = extractHeadings(source);
  const progressSections = headings
    .filter((h) => h.depth === 2)
    .map((h) => ({ id: h.id, label: h.label }));

  const index = docsManifest.findIndex((d) => d.slug === entry.slug);
  const prev = index > 0 ? docsManifest[index - 1] : undefined;
  const next = index < docsManifest.length - 1 ? docsManifest[index + 1] : undefined;

  const cardClass = cn(
    "group flex min-w-0 flex-1 flex-col gap-0.5 rounded-card border border-border px-4 py-3 transition-colors duration-instant hover:border-border-strong hover:bg-surface",
    focusRing,
  );

  return (
    <div className="flex gap-10 xl:gap-14">
      <article className="min-w-0 max-w-[720px] flex-1">
        <div className="mb-6 flex items-center justify-between gap-4">
          <Breadcrumbs
            items={[
              { label: "Docs", href: "/docs" },
              { label: entry.group },
              { label: entry.title },
            ]}
          />
          <CopyPageButton source={source} slug={entry.slug} />
        </div>

        <DocsMarkdown entry={entry} source={source} />

        <nav aria-label="Pagination" className="mt-14 flex flex-col gap-3 border-t border-border pt-8 sm:flex-row">
          {prev ? (
            <Link href={prev.slug ? `/docs/${prev.slug}` : "/docs"} className={cardClass}>
              <span className="flex items-center gap-1 text-caption text-text-subtle">
                <ArrowLeft width={12} height={12} strokeWidth={2} aria-hidden />
                Previous
              </span>
              <span className="truncate text-body-strong text-text-muted transition-colors group-hover:text-text">
                {prev.title}
              </span>
            </Link>
          ) : (
            <div className="hidden flex-1 sm:block" />
          )}
          {next ? (
            <Link href={next.slug ? `/docs/${next.slug}` : "/docs"} className={cn(cardClass, "items-end text-right")}>
              <span className="flex items-center gap-1 text-caption text-text-subtle">
                Next
                <ArrowRight width={12} height={12} strokeWidth={2} aria-hidden />
              </span>
              <span className="max-w-full truncate text-body-strong text-text-muted transition-colors group-hover:text-text">
                {next.title}
              </span>
            </Link>
          ) : (
            <div className="hidden flex-1 sm:block" />
          )}
        </nav>
      </article>

      <aside aria-label="Table of contents" className="hidden w-56 shrink-0 xl:block">
        <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto">
          <OnThisPage headings={headings} />
        </div>
      </aside>

      <Progress sections={progressSections} className="xl:hidden" />
    </div>
  );
}

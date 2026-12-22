import { DocsHeader } from "@/components/docs/DocsHeader";
import { DocsSidebar } from "@/components/docs/DocsSidebar";
import { buildDocsSearchIndex } from "@/lib/docs/docs-search-index";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const searchIndex = buildDocsSearchIndex();

  return (
    <div className="min-h-screen bg-bg font-sans text-text">
      <a
        href="#docs-content"
        className="sr-only z-50 rounded-control bg-surface-raised px-3 py-2 text-body text-text focus:not-sr-only focus:fixed focus:left-4 focus:top-2"
      >
        Skip to content
      </a>
      <DocsHeader searchIndex={searchIndex} />
      <div className="mx-auto flex max-w-[1440px]">
        <aside
          aria-label="Documentation"
          className="sticky top-12 hidden h-[calc(100vh-3rem)] w-64 shrink-0 overflow-y-auto border-r border-border px-3 py-6 md:block"
        >
          <DocsSidebar />
        </aside>
        <main id="docs-content" className="min-w-0 flex-1 px-5 py-8 md:px-10 lg:px-12">
          {children}
        </main>
      </div>
    </div>
  );
}

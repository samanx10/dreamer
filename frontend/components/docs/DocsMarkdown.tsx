import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import Link from "next/link";
import { isValidElement, type ReactNode } from "react";
import { Info } from "lucide-react";
import type { DocEntry } from "@/lib/docs/docs-manifest";
import { resolveDocHref } from "@/lib/docs/docs-content";
import { CopyButton } from "@/components/ui/CopyButton";

const linkClass =
  "text-accent underline decoration-accent/40 underline-offset-2 transition-colors duration-instant hover:decoration-accent";

const anchorClass =
  "ml-2 inline-block text-text-subtle no-underline opacity-0 transition-opacity duration-fast hover:text-accent group-hover/h:opacity-100 focus-visible:opacity-100 motion-reduce:transition-none";

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function Heading({
  as: Tag,
  id,
  className,
  children,
}: {
  as: "h2" | "h3" | "h4";
  id?: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <Tag id={id} className={`group/h scroll-mt-20 ${className}`}>
      {children}
      {id && (
        <a href={`#${id}`} className={anchorClass} aria-label={`Link to section: ${textOf(children)}`}>
          #
        </a>
      )}
    </Tag>
  );
}

function CodeBlock({ code, language }: { code: string; language?: string }) {
  return (
    <div className="group/code my-6 overflow-hidden rounded-card border border-log-border bg-log-bg">
      <div className="flex h-9 items-center justify-between border-b border-log-border pl-4 pr-1.5">
        <span className="font-mono text-caption text-log-muted">{language ?? "text"}</span>
        <CopyButton value={code} label="Copy code" className="text-log-muted hover:text-log-text" />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-[1.7] text-log-text">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function DocsMarkdown({ entry, source }: { entry: DocEntry; source: string }) {
  const components: Components = {
    h1: (props) => (
      <h1 id={props.id} className="mb-4 mt-0 scroll-mt-20 text-[28px] font-semibold leading-tight tracking-tight text-text md:text-[32px]">
        {props.children}
      </h1>
    ),
    h2: (props) => (
      <Heading as="h2" id={props.id} className="mb-3 mt-12 border-t border-border pt-8 text-title font-semibold tracking-tight text-text">
        {props.children}
      </Heading>
    ),
    h3: (props) => (
      <Heading as="h3" id={props.id} className="mb-2 mt-8 text-title-sm font-semibold text-text">
        {props.children}
      </Heading>
    ),
    h4: (props) => (
      <Heading as="h4" id={props.id} className="mb-2 mt-6 text-lead font-semibold text-text">
        {props.children}
      </Heading>
    ),
    p: (props) => <p className="mb-4 text-[15px] leading-[26px] text-text-muted">{props.children}</p>,
    a: (props) => {
      const rawHref = props.href ?? "";
      const href = resolveDocHref(entry, rawHref);
      const isExternal = /^https?:\/\//.test(href);
      if (isExternal) {
        return (
          <a href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>
            {props.children}
          </a>
        );
      }
      return (
        <Link href={href} className={linkClass}>
          {props.children}
        </Link>
      );
    },
    img: (props) => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={props.src} alt={props.alt ?? ""} className="my-8 w-full rounded-card border border-border" />
    ),
    ul: (props) => (
      <ul className="mb-4 list-outside list-disc space-y-1.5 pl-5 text-[15px] leading-[26px] text-text-muted marker:text-text-subtle">
        {props.children}
      </ul>
    ),
    ol: (props) => (
      <ol className="mb-4 list-outside list-decimal space-y-1.5 pl-5 text-[15px] leading-[26px] text-text-muted marker:text-text-subtle">
        {props.children}
      </ol>
    ),
    li: (props) => <li className="pl-1 [&>ol]:mb-0 [&>ol]:mt-1.5 [&>ul]:mb-0 [&>ul]:mt-1.5">{props.children}</li>,
    strong: (props) => <strong className="font-semibold text-text">{props.children}</strong>,
    code: (props) => (
      <code className="rounded-chip border border-border bg-surface px-1 py-px font-mono text-[0.86em] text-text">
        {props.children}
      </code>
    ),
    pre: (props) => {
      const child = Array.isArray(props.children) ? props.children[0] : props.children;
      if (isValidElement<{ className?: string; children?: ReactNode }>(child)) {
        const language = /language-([\w-]+)/.exec(child.props.className ?? "")?.[1];
        return <CodeBlock code={textOf(child.props.children).replace(/\n$/, "")} language={language} />;
      }
      return <CodeBlock code={textOf(props.children)} />;
    },
    blockquote: (props) => (
      <aside className="my-6 flex gap-3 rounded-card border border-border bg-surface px-4 py-3 [&_p:last-child]:mb-0 [&_p]:text-body [&_p]:leading-6">
        <Info width={16} height={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">{props.children}</div>
      </aside>
    ),
    hr: () => <hr className="my-10 border-border" />,
    table: (props) => (
      <div className="my-6 overflow-x-auto rounded-card border border-border">
        <table className="w-full border-collapse text-left text-body">{props.children}</table>
      </div>
    ),
    thead: (props) => <thead className="border-b border-border bg-surface">{props.children}</thead>,
    tbody: (props) => <tbody className="divide-y divide-border text-text-muted">{props.children}</tbody>,
    tr: (props) => <tr className="transition-colors duration-instant hover:bg-surface-hover/50">{props.children}</tr>,
    th: (props) => <th className="whitespace-nowrap px-3 py-2 text-caption font-medium text-text-subtle">{props.children}</th>,
    td: (props) => <td className="px-3 py-2 align-top [&_code]:whitespace-nowrap">{props.children}</td>,
  };

  return (
    <div className="docs-prose max-w-none">
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSlug]} components={components}>
        {source}
      </Markdown>
    </div>
  );
}

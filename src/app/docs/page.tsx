import { apiDocsHtml } from "@/lib/api-docs-html";

export const dynamic = "force-static";

export const metadata = { title: "Sozal API documentation" };

/** Public API docs, no login. Rendered from the same HTML as /api/docs and /api/v1/docs. */
export default function DocsPage() {
  const html = apiDocsHtml();
  const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? html;
  return <div dangerouslySetInnerHTML={{ __html: body }} />;
}

import { Card } from "@/components/ui/Card";
import type { TopPaths } from "@/lib/dashboard-types";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

function share(value: number, total: number): string {
  const percent = (value / total) * 100;
  return percent < 0.1 ? "<0.1%" : `${percent.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

export function TopPathsCard({ topPaths }: { topPaths: TopPaths }) {
  const { paths, totalRequests } = topPaths;
  const listed = paths.reduce((sum, path) => sum + path.requests, 0);
  const busiest = paths[0]?.requests ?? 0;

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-body-strong text-text">Top paths</h3>
        <p className="text-caption text-text-subtle">
          IDs and tokens in a path are grouped as <span className="font-mono">:id</span>. Query strings are never stored.
        </p>
      </div>
      {paths.length === 0 ? (
        <p className="py-6 text-center text-body text-text-muted">No paths recorded in this range yet. New requests will show up here.</p>
      ) : (
        <table className="w-full table-fixed text-body">
          <thead className="text-caption text-text-muted">
            <tr>
              <th scope="col" className="pb-1 text-left font-medium">
                Path
              </th>
              <th scope="col" className="w-20 pb-1 text-right font-medium">
                Requests
              </th>
              <th scope="col" className="hidden w-16 pb-1 text-right font-medium sm:table-cell">
                Share
              </th>
              <th scope="col" className="w-16 pb-1 text-right font-medium sm:w-24">
                <abbr title="Server and client errors (5xx and 4xx)" className="no-underline">
                  Errors
                </abbr>
              </th>
            </tr>
          </thead>
          <tbody>
            {paths.map((path) => {
              const errors = path.status4xx + path.status5xx;
              return (
                <tr key={path.path} className="border-t border-border">
                  <th scope="row" className="py-2 text-left font-normal">
                    <span className="block truncate font-mono text-caption text-text" title={path.path}>
                      {path.path}
                    </span>
                    <span aria-hidden className="mt-1 block h-1 rounded-r-full bg-accent" style={{ width: `max(2px, ${(path.requests / busiest) * 100}%)` }} />
                  </th>
                  <td className="py-2 text-right text-text tabular">{path.requests.toLocaleString("en-US")}</td>
                  <td className="hidden py-2 text-right text-text-muted tabular sm:table-cell">{share(path.requests, totalRequests)}</td>
                  <td
                    className={cn("py-2 text-right tabular", path.status5xx > 0 ? "text-danger" : errors > 0 ? "text-text" : "text-text-subtle")}
                    title={errors > 0 ? `${path.status5xx.toLocaleString("en-US")} server (5xx), ${path.status4xx.toLocaleString("en-US")} client (4xx)` : undefined}
                  >
                    {errors.toLocaleString("en-US")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {totalRequests > listed && paths.length > 0 && (
        <p className="border-t border-border pt-3 text-caption text-text-subtle tabular">{pluralize(totalRequests - listed, "more request")} on other paths</p>
      )}
    </Card>
  );
}

import { comparisonRows, comparisonSources } from "@/lib/comparison";
import { APP_NAME } from "@/lib/brand";

export function ComparisonTable() {
  return (
    <div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-card">
        <table className="w-full min-w-[760px] border-collapse text-left text-sm">
          <thead className="bg-muted">
            <tr>
              <th className="px-4 py-3 font-medium"> </th>
              <th className="px-4 py-3 font-medium">{APP_NAME}</th>
              <th className="px-4 py-3 font-medium">Buffer</th>
              <th className="px-4 py-3 font-medium">Hootsuite</th>
              <th className="px-4 py-3 font-medium">Later</th>
            </tr>
          </thead>
          <tbody>
            {comparisonRows.map((row) => (
              <tr key={row.label} className="border-t border-divider align-top">
                <th className="px-4 py-4 font-medium">{row.label}</th>
                <td className="px-4 py-4 text-muted-foreground">{row.postly}</td>
                <td className="px-4 py-4 text-muted-foreground">{row.buffer}</td>
                <td className="px-4 py-4 text-muted-foreground">{row.hootsuite}</td>
                <td className="px-4 py-4 text-muted-foreground">{row.later}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-4 space-y-2 text-xs text-muted-foreground">
        {comparisonSources.map((source) => (
          <li key={source.url}>
            <a className="underline underline-offset-2" href={source.url}>
              {source.name}
            </a>
            . {source.note}
          </li>
        ))}
        <li>Competitor plans change. This table is a reading of those public pages, not a quote from their sales teams, and it leaves out add-ons, taxes, and legacy plans.</li>
      </ul>
    </div>
  );
}

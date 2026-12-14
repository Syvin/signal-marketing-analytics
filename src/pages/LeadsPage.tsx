import { useState } from "react";
import { useQuery } from "convex/react";
import { CalendarCheck, PhoneIncoming, Trophy, Users } from "lucide-react";

import { api } from "@convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { RangePicker } from "@/components/RangePicker";
import { ChannelBars } from "@/components/charts/ChannelBars";
import { MetricTrend } from "@/components/charts/MetricTrend";
import { formatDateTime, formatNumber } from "@/lib/format";

/**
 * Leads and the pipeline — the only page here counting people rather than
 * impressions.
 *
 * The pipeline board is a **snapshot**, and the caption says so. GoHighLevel
 * exposes no stage-transition history, so there is no honest way to show how long
 * something has sat in a stage or when it moved. What can be known is where
 * everything stands today, and read across days that still answers the question
 * that matters: is work piling up before the estimate?
 */

const CURRENCY = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function LeadsPage() {
  const [days, setDays] = useState(28);
  const overview = useQuery(api.dashboard.overview, { days });
  const outcomes = useQuery(
    api.leads.outcomes,
    overview === undefined
      ? "skip"
      : { start: overview.range.start, end: overview.range.end },
  );
  const pipeline = useQuery(api.leads.pipeline, {});
  const recent = useQuery(api.leads.recent, { limit: 60 });

  if (overview === undefined) return <Skeleton className="h-96 w-full" />;

  const leadsStage = overview.stages.find((stage) => stage.key === "leads");
  const totalLeads = leadsStage?.value ?? 0;
  const previousLeads = leadsStage?.previous ?? 0;
  const leadDelta =
    previousLeads === 0 ? undefined : ((totalLeads - previousLeads) / previousLeads) * 100;

  type PipelineRow = NonNullable<typeof pipeline>[number];
  const byPipeline = new Map<string, PipelineRow[]>();
  for (const row of pipeline ?? []) {
    const existing = byPipeline.get(row.pipelineName) ?? [];
    byPipeline.set(row.pipelineName, [...existing, row]);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leads"
        description="Contacts created in GoHighLevel, where they came from, and where they stand now."
        actions={<RangePicker value={days} onChange={setDays} />}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="New leads"
          value={formatNumber(totalLeads)}
          definition="Contacts created in the CRM during this period, whatever channel they arrived through."
          icon={Users}
          {...(leadDelta === undefined ? {} : { deltaPercent: leadDelta })}
          footer={`vs ${formatNumber(previousLeads)} in the previous ${String(days)} days`}
        />
        <StatCard
          label="Booked"
          value={outcomes === undefined ? "—" : formatNumber(outcomes.booked)}
          definition="Opportunities that reached an estimate or a booked call in this period, including those that went on to be won. Matched on stage name, so renaming a stage in GoHighLevel can change this."
          icon={CalendarCheck}
        />
        <StatCard
          label="Won"
          value={outcomes === undefined ? "—" : formatNumber(outcomes.won)}
          definition="Opportunities marked won in this period."
          icon={Trophy}
          footer={
            outcomes === undefined ? undefined : `${CURRENCY.format(outcomes.wonValue)} in value`
          }
        />
        <StatCard
          label="Lost"
          value={outcomes === undefined ? "—" : formatNumber(outcomes.lost)}
          definition="Opportunities marked lost in this period. Worth reading beside Won rather than alone — the ratio moves for reasons the count does not show."
          icon={PhoneIncoming}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Leads per day</CardTitle>
          </CardHeader>
          <CardContent>
            <MetricTrend
              data={overview.series}
              dataKey="leads"
              label="Leads"
              slot={2}
              height={200}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">By channel</CardTitle>
          </CardHeader>
          <CardContent>
            <ChannelBars rows={overview.channels} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Pipeline, as it stands today</CardTitle>
          <p className="text-muted-foreground text-xs">
            A snapshot of open opportunities, not a history. GoHighLevel does not expose
            when something moved between stages, so this is what can honestly be shown —
            where everything sits right now. Won and lost work has left the pipeline and is
            counted above instead.
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {pipeline === undefined || pipeline.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
              No open opportunities.
            </p>
          ) : (
            [...byPipeline.entries()].map(([name, rows]) => {
              const max = Math.max(...rows.map((row) => row.count), 1);
              return (
                <div key={name}>
                  <h3 className="mb-2 text-sm font-medium">{name}</h3>
                  <div className="space-y-2">
                    {rows.map((row) => (
                      <div
                        key={row.stageId}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"
                      >
                        <div className="min-w-0">
                          <div className="mb-1 flex items-center gap-2">
                            <span className="truncate text-sm">{row.stageName}</span>
                            {row.booked ? (
                              <Badge variant="outline" className="shrink-0 text-[10px]">
                                booked
                              </Badge>
                            ) : null}
                          </div>
                          <div className="bg-muted h-2 overflow-hidden rounded-full">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${String((row.count / max) * 100)}%`,
                                background: row.booked
                                  ? "var(--chart-3)"
                                  : "var(--chart-1)",
                              }}
                            />
                          </div>
                        </div>
                        <div className="w-32 shrink-0 text-right">
                          <span className="tabular text-sm font-medium">{row.count}</span>
                          {row.value > 0 ? (
                            <span className="text-muted-foreground tabular ml-2 text-xs">
                              {CURRENCY.format(row.value)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Recent leads</CardTitle>
          <p className="text-muted-foreground text-xs">
            The channel is derived; the source beside it is exactly what the CRM recorded,
            untouched.
          </p>
        </CardHeader>
        <CardContent>
          {recent === undefined || recent.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
              No leads synced yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="text-muted-foreground border-b text-xs">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Name</th>
                    <th className="px-3 py-2 text-left font-medium">Channel</th>
                    <th className="px-3 py-2 text-left font-medium">CRM source</th>
                    <th className="px-3 py-2 text-left font-medium">Arrived</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {recent.map((lead) => (
                    <tr key={lead._id}>
                      <td className="px-3 py-2">
                        {lead.name ?? (
                          <span className="text-muted-foreground">{lead.phone ?? "Unnamed"}</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="outline" className="text-[10px]">
                          {lead.channel}
                        </Badge>
                      </td>
                      <td className="text-muted-foreground max-w-0 truncate px-3 py-2 text-xs">
                        {lead.source ?? "—"}
                      </td>
                      <td className="text-muted-foreground px-3 py-2 text-xs whitespace-nowrap">
                        {formatDateTime(lead.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

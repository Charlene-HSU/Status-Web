import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { Incident } from "@status-web/api-types";
import { Button, IncidentMarkdown } from "@status-web/ui";
import { ApiError, historyQuery, incidentQuery, summaryQuery } from "../lib/api";
import { site } from "../lib/content";
import { t, template } from "../lib/i18n";
import { absoluteTime } from "../lib/format";
import { useLanguage } from "./layout";

export function IncidentCard({ incident }: { incident: Incident }) {
  const lang = useLanguage();
  const copy = (key: string) => t(site.ui[key], lang);
  const latest = incident.updates.at(-1);
  return (
    <article className="flex flex-col gap-4 rounded-lg border border-rule bg-surface p-6">
      <div className="flex flex-wrap gap-3 font-mono text-caption text-yellow">
        <span>{copy(incident.impact)}</span>
        <span>{copy(incident.state)}</span>
      </div>
      <h3 className="text-lead font-bold">
        <Link to="/$lang/incidents/" params={{ lang }} search={{ id: incident.id }}>
          {t(incident.title, lang)}
        </Link>
      </h3>
      <time dateTime={incident.startedAt} className="font-mono text-caption text-gray">
        {absoluteTime(incident.startedAt, lang)}
      </time>
      {incident.scheduledFor && (
        <p className="text-body text-gray">
          {template(copy("schedule"), {
            start: absoluteTime(incident.scheduledFor.start, lang),
            end: absoluteTime(incident.scheduledFor.end, lang),
          })}
        </p>
      )}
      {latest && <IncidentMarkdown>{t(latest.body, lang)}</IncidentMarkdown>}
      <Link
        className="self-start text-body text-blue underline"
        to="/$lang/incidents/"
        params={{ lang }}
        search={{ id: incident.id }}
      >
        {copy("details")}
      </Link>
    </article>
  );
}
export function History({ id }: { id?: string }) {
  return id ? <IncidentDetail id={id} /> : <IncidentHistory />;
}
function IncidentHistory() {
  const lang = useLanguage();
  const query = useInfiniteQuery(historyQuery);
  const copy = (key: string) => t(site.ui[key], lang);
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const groups = items.reduce((map, i) => {
    const key = new Intl.DateTimeFormat(lang, { month: "long", year: "numeric" }).format(
      new Date(i.startedAt),
    );
    map.set(key, [...(map.get(key) ?? []), i]);
    return map;
  }, new Map<string, Incident[]>());
  return (
    <>
      <h1 className="text-display">{copy("history")}</h1>
      {query.isPending && (
        <p role="status" className="text-gray">
          {copy("loading")}
        </p>
      )}
      {query.isError && (
        <div role="alert">
          <p>{copy("fetchError")}</p>
          <Button onClick={() => void query.refetch()}>{copy("retry")}</Button>
        </div>
      )}
      {query.isSuccess && !items.length && <p className="text-gray">{copy("noIncidents")}</p>}
      {[...groups].map(([month, incidents]) => (
        <section key={month} className="flex flex-col gap-4">
          <h2 className="text-h2">{month}</h2>
          {incidents.map((incident) => (
            <IncidentCard key={incident.id} incident={incident} />
          ))}
        </section>
      ))}
      {query.hasNextPage && (
        <Button
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
          className="self-start"
        >
          {copy("more")}
        </Button>
      )}
    </>
  );
}
function IncidentDetail({ id }: { id: string }) {
  const lang = useLanguage();
  const query = useQuery(incidentQuery(id));
  const summary = useQuery(summaryQuery);
  const copy = (key: string) => t(site.ui[key], lang);
  const incident = query.data;
  return (
    <>
      <Link to="/$lang/incidents/" params={{ lang }} className="text-body text-blue underline">
        {copy("back")}
      </Link>
      {!incident ? (
        <>
          <h1 className="text-h1">
            {query.isPending
              ? copy("loading")
              : query.error instanceof ApiError && query.error.status === 404
                ? copy("incidentNotFound")
                : copy("fetchError")}
          </h1>
          {query.isError && !(query.error instanceof ApiError && query.error.status === 404) && (
            <Button onClick={() => void query.refetch()}>{copy("retry")}</Button>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-col gap-3">
            <p className="font-mono text-body text-yellow">
              {copy(incident.impact)} · {copy(incident.state)}
            </p>
            <h1 className="text-h1">{t(incident.title, lang)}</h1>
            <p className="text-body text-gray">
              {copy("affected")}:{" "}
              {incident.affectedServiceIds
                .map((serviceId) => {
                  const service = summary.data?.groups
                    .flatMap((g) => g.services)
                    .find((s) => s.id === serviceId);
                  return service ? t(service.name, lang) : serviceId;
                })
                .join(", ")}
            </p>
          </div>
          <section className="flex flex-col gap-6">
            <h2 className="text-h2">{copy("timeline")}</h2>
            {[...incident.updates].reverse().map((update, i) => (
              <article
                key={`${update.at}-${i}`}
                className="flex flex-col gap-3 border-l border-rule pl-6"
              >
                <div className="flex flex-wrap gap-4 font-mono text-caption">
                  <span>{copy(update.state)}</span>
                  <time dateTime={update.at} className="text-gray">
                    {absoluteTime(update.at, lang)}
                  </time>
                </div>
                <IncidentMarkdown>{t(update.body, lang)}</IncidentMarkdown>
              </article>
            ))}
          </section>
        </>
      )}
    </>
  );
}

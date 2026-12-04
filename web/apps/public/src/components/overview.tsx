import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Info } from "lucide-react";
import { Hint, StatusBadge, UptimeBar } from "@status-web/ui";
import { summaryQuery } from "../lib/api";
import { site } from "../lib/content";
import { t, template } from "../lib/i18n";
import { uptime } from "../lib/format";
import { useLanguage } from "./layout";
import { StatusBanner } from "./status-banner";
import { IncidentCard } from "./incidents";

export function Overview() {
  const lang = useLanguage();
  const query = useQuery(summaryQuery);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const copy = (key: string) => t(site.ui[key], lang);
  return (
    <>
      <StatusBanner
        lang={lang}
        data={query.data}
        loading={query.isPending}
        error={query.isError}
        retry={() => void query.refetch()}
        now={now}
      />
      {!!query.data?.activeIncidents.length && (
        <section className="flex flex-col gap-4">
          <h2 className="text-h2">{copy("active")}</h2>
          {query.data.activeIncidents.map((incident) => (
            <IncidentCard key={incident.id} incident={incident} />
          ))}
        </section>
      )}
      {!!query.data?.maintenance.length && (
        <section className="flex flex-col gap-4">
          <h2 className="text-h2">{copy("maintenance")}</h2>
          {query.data.maintenance.map((incident) => (
            <IncidentCard key={incident.id} incident={incident} />
          ))}
        </section>
      )}
      {query.data?.groups.map((group) => (
        <section key={group.id} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-h2">{t(group.name, lang)}</h2>
            <span className="font-mono text-caption text-gray">{copy("range")}</span>
          </div>
          <div className="flex flex-col gap-1">
            {group.services.map((service, i) => (
              <article
                key={service.id}
                className={`flex flex-col gap-4 border border-rule bg-surface p-5 ${i === 0 ? "rounded-t-xl" : "rounded-t-sm"} ${i === group.services.length - 1 ? "rounded-b-xl" : "rounded-b-sm"}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-lead">
                      {service.id === "website" ? (
                        <a href={site.meta.mainSiteUrl} className="underline underline-offset-4">
                          {t(service.name, lang)}
                        </a>
                      ) : (
                        t(service.name, lang)
                      )}
                    </h3>
                    {service.description && (
                      <Hint content={t(service.description, lang)}>
                        <span tabIndex={0} className="text-gray">
                          <Info className="size-4" aria-label={t(service.description, lang)} />
                        </span>
                      </Hint>
                    )}
                  </div>
                  <StatusBadge status={service.status} label={copy(service.status)} />
                </div>
                <div className="flex flex-col gap-2">
                  <UptimeBar
                    days={service.days}
                    label={template(copy("bar"), {
                      service: t(service.name, lang),
                      percent: uptime(service.uptime90d, lang, copy("noData")),
                    })}
                    describeDay={(day) =>
                      template(copy("day"), {
                        date: day.date,
                        status: day.uptime === null ? copy("noData") : copy(day.worst ?? "unknown"),
                        percent: uptime(day.uptime, lang, copy("noData")),
                      })
                    }
                    incidentLink={(id) => (
                      <Link
                        to="/$lang/incidents/"
                        params={{ lang }}
                        search={{ id }}
                        className="text-blue underline"
                      >
                        {[
                          ...(query.data?.activeIncidents ?? []),
                          ...(query.data?.maintenance ?? []),
                        ].find((v) => v.id === id)?.title
                          ? t(
                              [...query.data!.activeIncidents, ...query.data!.maintenance].find(
                                (v) => v.id === id,
                              )!.title,
                              lang,
                            )
                          : copy("details")}
                      </Link>
                    )}
                  />
                  <div className="flex justify-between font-mono text-caption text-gray">
                    <span>
                      <span className="hidden md:inline">{copy("oldest")}</span>
                      <span className="md:hidden">{copy("oldestMobile")}</span>
                    </span>
                    <span>
                      {template(copy("uptime"), {
                        percent: uptime(service.uptime90d, lang, copy("noData")),
                      })}
                    </span>
                    <span>{copy("today")}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

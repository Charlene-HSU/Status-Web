import { useEffect } from "react";
import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Activity } from "lucide-react";
import { Dropdown } from "@status-web/ui";
import { site } from "../lib/content";
import { normalizeLang, rememberLanguage, t, type Lang } from "../lib/i18n";

export function useLanguage(): Lang {
  return normalizeLang(
    useRouterState({ select: (s) => s.location.pathname }).split("/")[1] || "en",
  );
}
export function Layout() {
  const lang = useLanguage();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.search });
  const history = pathname.includes("/incidents/");
  const copy = (key: string) => t(site.ui[key], lang);
  useEffect(() => {
    document.documentElement.lang = lang;
    rememberLanguage(lang);
  }, [lang]);
  const path = history ? "/incidents/" : "/";
  return (
    <>
      <title>{copy("title")}</title>
      <meta name="description" content={copy("description")} />
      <link rel="canonical" href={`${site.meta.url}/${lang}${path}`} />
      {(["en", "zh-TW"] as const).map((locale) => (
        <link
          key={locale}
          rel="alternate"
          hrefLang={locale}
          href={`${site.meta.url}/${locale}${path}`}
        />
      ))}
      <a href="#main" className="sr-only focus:not-sr-only focus:p-4">
        {copy("skip")}
      </a>
      <header className="border-b border-rule">
        <nav
          className="mx-auto flex max-w-content flex-wrap items-center justify-between gap-4 px-6 py-5"
          aria-label={copy("overview")}
        >
          <Link
            to="/$lang/"
            params={{ lang }}
            className="flex items-center gap-3 font-mono text-lead"
          >
            <Activity className="size-5" aria-hidden />
            {copy("brand")}
          </Link>
          <div className="flex flex-wrap items-center gap-5 font-mono text-body">
            <Link
              to="/$lang/"
              params={{ lang }}
              activeProps={{ className: "text-foreground" }}
              inactiveProps={{ className: "text-gray" }}
              activeOptions={{ exact: true }}
            >
              {copy("overview")}
            </Link>
            <Link
              to="/$lang/incidents/"
              params={{ lang }}
              className={history ? "text-foreground" : "text-gray"}
            >
              {copy("history")}
            </Link>
            <Dropdown
              label={lang === "en" ? "EN" : "繁中"}
              items={(["en", "zh-TW"] as const).map((locale) => ({
                label: locale === "en" ? "English" : "繁體中文",
                render: history ? (
                  <Link to="/$lang/incidents/" params={{ lang: locale }} search={search} />
                ) : (
                  <Link to="/$lang/" params={{ lang: locale }} search={search} />
                ),
              }))}
            />
          </div>
        </nav>
      </header>
      <main
        id="main"
        className="mx-auto flex min-h-160 max-w-content flex-col gap-10 px-6 py-12 md:py-16"
      >
        <Outlet />
      </main>
      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-content flex-wrap justify-between gap-5 px-6 py-8 text-body text-gray">
          <a href={site.meta.mainSiteUrl}>{copy("mainSite")}</a>
          <Link to="/$lang/incidents/" params={{ lang }}>
            {copy("history")}
          </Link>
          <span>{copy("license")}</span>
        </div>
      </footer>
    </>
  );
}
export function NotFound() {
  const lang = useLanguage();
  return (
    <section className="mx-auto flex max-w-content flex-col gap-6 px-6 py-16">
      <h1 className="text-h1">{t(site.ui.notFound, lang)}</h1>
      <Link to="/$lang/" params={{ lang }} className="text-blue underline">
        {t(site.ui.overview, lang)}
      </Link>
    </section>
  );
}

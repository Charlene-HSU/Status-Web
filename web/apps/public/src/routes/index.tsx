import { useEffect } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { preferredLanguage } from "../lib/i18n";
import { site } from "../lib/content";
import { t } from "../lib/i18n";
export const Route = createFileRoute("/")({ component: LanguageRedirect });
function LanguageRedirect() {
  const navigate = useNavigate();
  useEffect(() => {
    void navigate({
      to: "/$lang/",
      params: { lang: preferredLanguage() },
      search: (previous) => previous,
      replace: true,
    });
  }, [navigate]);
  return (
    <main className="mx-auto flex max-w-content flex-col gap-6 px-6 py-16">
      <h1 className="text-h1">
        {t(site.ui.choose, "en")} / {t(site.ui.choose, "zh-TW")}
      </h1>
      <Link to="/$lang/" params={{ lang: "en" }}>
        English
      </Link>
      <Link to="/$lang/" params={{ lang: "zh-TW" }}>
        繁體中文
      </Link>
    </main>
  );
}

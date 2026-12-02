import { Button, Hint, Terminal, statusMeta } from "@status-web/ui";
import type { Summary } from "@status-web/api-types";
import { site } from "../lib/content";
import { t, template, type Lang } from "../lib/i18n";
import { absoluteTime, relativeTime } from "../lib/format";

export function StatusBanner({
  data,
  loading,
  error,
  retry,
  lang,
  now = Date.now(),
}: {
  data?: Summary;
  loading: boolean;
  error: boolean;
  retry: () => void;
  lang: Lang;
  now?: number;
}) {
  const status = data?.overall ?? "unknown";
  const { icon: Icon, color } = statusMeta[status];
  const stale =
    !!data && (error || now - Date.parse(data.generatedAt) > site.staleAfterSeconds * 1000);
  const copy = (key: string) => t(site.ui[key], lang);
  const title = data ? copy(`banner_${status}`) : loading ? copy("loading") : copy("fetchError");
  return (
    <Terminal title={copy("terminal")}>
      <p className="font-mono text-body text-gray">{copy("prompt")}</p>
      <div aria-live="polite" aria-atomic="true">
        <h1 className={`flex items-start gap-4 text-h1 ${data ? color : "text-gray"}`}>
          <Icon className="mt-1 size-8 shrink-0" aria-hidden />
          <span>
            {title}
            <span
              className="animate-cursor-blink ml-2 inline-block h-6 w-3 bg-current"
              aria-hidden
            />
          </span>
        </h1>
      </div>
      {data && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-caption text-gray">
          <Hint content={absoluteTime(data.generatedAt, lang)}>
            <time dateTime={data.generatedAt} tabIndex={0}>
              {template(copy("updated"), { time: relativeTime(data.generatedAt, lang, now) })}
            </time>
          </Hint>
          <span className="font-mono">{copy("autoRefresh")}</span>
        </div>
      )}
      {stale && (
        <p className="text-body text-yellow" role="status">
          {copy("stale")}
        </p>
      )}
      {error && (
        <Button onClick={retry} className="self-start">
          {copy("retry")}
        </Button>
      )}
    </Terminal>
  );
}

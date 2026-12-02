import type { Lang } from "./i18n";
export function uptime(value: number | null, lang: Lang, noData: string): string {
  if (value === null) return noData;
  if (value === 1) return "100%";
  return (
    new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      Math.floor(value * 10_000) / 100,
    ) + "%"
  );
}
export function absoluteTime(value: string, lang: Lang) {
  return new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "long" }).format(
    new Date(value),
  );
}
export function relativeTime(value: string, lang: Lang, now = Date.now()) {
  const seconds = Math.round((Date.parse(value) - now) / 1000);
  const [scale, unit] =
    Math.abs(seconds) < 60
      ? ([1, "second"] as const)
      : Math.abs(seconds) < 3600
        ? ([60, "minute"] as const)
        : Math.abs(seconds) < 86400
          ? ([3600, "hour"] as const)
          : ([86400, "day"] as const);
  return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(
    Math.round(seconds / scale),
    unit,
  );
}

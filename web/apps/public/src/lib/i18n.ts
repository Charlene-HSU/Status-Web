import type { Localized } from "@status-web/api-types";
export type Lang = "en" | "zh-TW";
export function normalizeLang(value: string): Lang {
  return value.toLowerCase().startsWith("zh") ? "zh-TW" : "en";
}
export function t(value: Localized, lang: Lang): string {
  return typeof value === "string" ? value : value[lang] || value[lang === "en" ? "zh-TW" : "en"];
}
export function template(value: string, params: Record<string, string | number>): string {
  return value.replace(/\{(\w+)\}/g, (_, key: string) => String(params[key] ?? `{${key}}`));
}
export function rememberLanguage(lang: Lang) {
  try {
    localStorage.setItem("status-language", lang);
  } catch {
    /* Storage can be disabled. */
  }
}
export function preferredLanguage(): Lang {
  try {
    const saved = localStorage.getItem("status-language");
    if (saved === "en" || saved === "zh-TW") return saved;
  } catch {
    /* Storage can be disabled. */
  }
  return normalizeLang(navigator.languages[0] || navigator.language || "en");
}

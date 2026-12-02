export function age(value: string | null, now = Date.now()) {
  if (!value) return "—";
  const s = Math.max(0, Math.floor((now - Date.parse(value)) / 1000));
  return s < 60
    ? `${s}s`
    : s < 3600
      ? `${Math.floor(s / 60)}m`
      : s < 86400
        ? `${Math.floor(s / 3600)}h`
        : `${Math.floor(s / 86400)}d`;
}
export function bytes(value: number | null) {
  if (value === null) return "—";
  const unit = value >= 2 ** 30 ? "GiB" : "MiB";
  return `${new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 1 }).format(value / (unit === "GiB" ? 2 ** 30 : 2 ** 20))} ${unit}`;
}
export function cpu(value: number | null) {
  return value === null ? "—" : `${Math.floor(value)}m`;
}
export function date(value: string) {
  return new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium", timeStyle: "long" }).format(
    new Date(value),
  );
}
export function percentage(value: number | null) {
  return value === null ? "—" : `${Math.floor(value * 10000) / 100}%`;
}

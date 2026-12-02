import type { ReactNode } from "react";
import { Toolbar } from "@base-ui/react/toolbar";
import { Tooltip } from "@base-ui/react/tooltip";
import type { Day, Status } from "@status-web/api-types";
import { cn } from "./cn";
import { statusMeta } from "./status";
import { focusRing } from "./primitives";

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: Status;
  label: string;
  className?: string;
}) {
  const { icon: Icon, color } = statusMeta[status];
  return (
    <span className={cn("inline-flex items-center gap-2 font-mono text-body", color, className)}>
      <Icon className="size-4 shrink-0" aria-hidden />
      <span>{label}</span>
    </span>
  );
}
export function Terminal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-rule bg-surface">
      <div className="flex items-center gap-2 border-b border-rule px-5 py-3 font-mono text-caption text-gray">
        <span className="size-2 rounded-full bg-gray" />
        <span className="size-2 rounded-full bg-rule" />
        <span className="size-2 rounded-full bg-rule" />
        <span className="ml-3">{title}</span>
      </div>
      <div className="flex flex-col gap-5 p-6 md:p-8">{children}</div>
    </div>
  );
}
export function UptimeBar({
  days,
  label,
  describeDay,
  incidentLink,
}: {
  days: Day[];
  label: string;
  describeDay: (day: Day) => string;
  incidentLink?: (id: string) => ReactNode;
}) {
  return (
    <Toolbar.Root aria-label={label} className="flex gap-px">
      {days.map((day, index) => (
        <Tooltip.Root key={day.date}>
          <Tooltip.Trigger
            render={<Toolbar.Button />}
            aria-label={describeDay(day)}
            className={cn(
              "h-8 min-w-0 flex-1 rounded-xs",
              focusRing,
              day.uptime === null ? "bg-rule" : statusMeta[day.worst ?? "unknown"].background,
              index < days.length - 30 && "hidden md:block",
            )}
          />
          <Tooltip.Portal>
            <Tooltip.Positioner className="z-50" sideOffset={8}>
              <Tooltip.Popup className="flex max-w-80 flex-col gap-2 rounded-md border border-rule bg-surface p-3 font-mono text-caption">
                <span>{describeDay(day)}</span>
                {day.incidentIds.map((id) => (
                  <span key={id}>{incidentLink?.(id)}</span>
                ))}
              </Tooltip.Popup>
            </Tooltip.Positioner>
          </Tooltip.Portal>
        </Tooltip.Root>
      ))}
    </Toolbar.Root>
  );
}
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const max = Math.max(1, ...values.map((v) => v ?? 0));
  const segments: string[] = [];
  let segment = "";
  values.forEach((v, i) => {
    if (v === null) {
      if (segment) segments.push(segment);
      segment = "";
    } else segment += `${(i * 300) / Math.max(1, values.length - 1)},${60 - (v / max) * 55} `;
  });
  if (segment) segments.push(segment);
  return (
    <svg viewBox="0 0 300 64" role="img" aria-label={label} className="h-16 w-full text-green">
      {segments.map((points, i) => (
        <polyline key={i} points={points} fill="none" stroke="currentColor" strokeWidth="2" />
      ))}
    </svg>
  );
}

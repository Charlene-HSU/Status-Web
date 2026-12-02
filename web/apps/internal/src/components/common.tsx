import type { ReactNode } from "react";
import { Button, Field, Input, SelectField, StatusBadge, k8sStatus } from "@status-web/ui";
import { ApiError } from "../lib/api";
import { text } from "../lib/content";
import { type Filters } from "../lib/filters";
import { useNavigate, useSearch } from "@tanstack/react-router";

export function QueryState({
  pending,
  error,
  retry,
}: {
  pending: boolean;
  error: Error | null;
  retry: () => void;
}) {
  if (pending)
    return (
      <p className="text-gray" role="status">
        {text("loading")}
      </p>
    );
  if (error)
    return (
      <div className="flex flex-col items-start gap-4" role="alert">
        <p className="text-red">
          {text(error instanceof ApiError && error.status === 404 ? "notFound" : "error")}
        </p>
        <Button onClick={retry}>{text("retry")}</Button>
      </div>
    );
  return null;
}
export function K8sBadge({ state }: { state: string }) {
  return <StatusBadge status={k8sStatus(state)} label={state} />;
}
export function DataTable({ headers, children }: { headers: string[]; children: ReactNode }) {
  return (
    <div className="max-w-full overflow-x-auto rounded-lg border border-rule bg-surface">
      <table className="w-full text-left text-body [&_td]:border-t [&_td]:border-rule [&_td]:p-4 [&_th]:p-4 [&_th]:font-normal [&_th]:text-gray [&_td:first-child]:sticky [&_td:first-child]:left-0 [&_td:first-child]:bg-surface">
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function Empty() {
  return <p className="text-body text-gray">{text("empty")}</p>;
}
export function useFilters() {
  const search = useSearch({ strict: false }) as Partial<Filters>;
  const navigate = useNavigate();
  const update = (key: keyof Filters, value: string | boolean) => {
    void navigate({
      to: "./",
      search: (previous) => ({ ...previous, [key]: value || undefined }),
      replace: true,
    });
  };
  return { search, update };
}
export function FiltersBar({
  namespaces,
  kinds,
  states,
  eventTypes,
}: {
  namespaces?: string[];
  kinds?: string[];
  states?: string[];
  eventTypes?: boolean;
}) {
  const { search, update } = useFilters();
  const options = (values: string[]) => [
    { value: "", label: text("all") },
    ...values.map((value) => ({ value, label: value })),
  ];
  return (
    <div className="flex flex-wrap items-end gap-4">
      <Field.Root className="flex flex-col gap-2">
        <Field.Label className="text-body text-gray">{text("search")}</Field.Label>
        <Input value={search.q ?? ""} onValueChange={(value) => update("q", value)} />
      </Field.Root>
      {namespaces && (
        <SelectField
          label={text("namespace")}
          value={search.namespace ?? ""}
          onChange={(v) => update("namespace", v)}
          options={options(namespaces)}
        />
      )}
      {kinds && (
        <SelectField
          label={text("kind")}
          value={search.kind ?? ""}
          onChange={(v) => update("kind", v)}
          options={options(kinds)}
        />
      )}
      {states && (
        <SelectField
          label={text("state")}
          value={search.state ?? ""}
          onChange={(v) => update("state", v)}
          options={options(states)}
        />
      )}
      {eventTypes && (
        <>
          <SelectField
            label={text("type")}
            value={search.type ?? ""}
            onChange={(v) => update("type", v)}
            options={options(["Warning", "Normal"])}
          />
          <SelectField
            label={text("since")}
            value={search.since ?? "1h"}
            onChange={(v) => update("since", v)}
            options={[
              { value: "1h", label: text("hour") },
              { value: "24h", label: text("day") },
              { value: "7d", label: text("week") },
            ]}
          />
        </>
      )}
      <SelectField
        label={text("sort")}
        value={search.sort ?? "name"}
        onChange={(v) => update("sort", v)}
        options={[
          { value: "name", label: text("name") },
          { value: "state", label: text("state") },
        ]}
      />
    </div>
  );
}
export function matches(name: string, search: Partial<Filters>) {
  return !search.q || name.toLowerCase().includes(search.q.toLowerCase());
}

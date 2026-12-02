import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import {
  incidentInputSchema,
  updateInputSchema,
  type InternalIncident,
} from "@status-web/api-types/internal";
import {
  Button,
  CheckField,
  ConfirmDialog,
  Field,
  Form,
  IncidentMarkdown,
  Input,
  SelectField,
  Tabs,
  TextArea,
  Toast,
  buttonVariants,
} from "@status-web/ui";
import { addUpdate, incidentQuery, incidentsQuery, saveIncident, servicesQuery } from "../lib/api";
import { localized, text } from "../lib/content";
import { date } from "../lib/format";
import { DataTable, Empty, QueryState } from "./common";

export function Incidents() {
  const query = useQuery(incidentsQuery);
  return (
    <>
      <div className="flex flex-wrap justify-between gap-4">
        <h1 className="text-h1">{text("incidents")}</h1>
        <Link to="/incidents/new/" className={buttonVariants()}>
          {text("newIncident")}
        </Link>
      </div>
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {query.data?.items.length ? (
        <DataTable headers={[text("title"), text("state"), text("visibility"), text("time")]}>
          {query.data.items.map((i) => (
            <tr key={i.id}>
              <td>
                <Link to="/incidents/$id/" params={{ id: i.id }} className="text-blue">
                  {localized(i.title)}
                </Link>
              </td>
              <td>{text(i.state)}</td>
              <td>{text(i.published ? "published" : "draft")}</td>
              <td className="font-mono text-caption">{date(i.startedAt)}</td>
            </tr>
          ))}
        </DataTable>
      ) : (
        query.isSuccess && <Empty />
      )}
    </>
  );
}
export function IncidentPage({ id }: { id?: string }) {
  const query = useQuery({ ...incidentQuery(id ?? "new"), enabled: !!id });
  if (id && !query.data)
    return (
      <>
        <h1 className="text-h1">{text("editIncident")}</h1>
        <QueryState
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
      </>
    );
  return <Editor key={id ?? "new"} initial={query.data} />;
}
const toPair = (v: InternalIncident["title"] | undefined) =>
  typeof v === "string" ? { en: v, "zh-TW": "" } : (v ?? { en: "", "zh-TW": "" });
const localDate = (v: string | undefined) => {
  if (!v) return "";
  const d = new Date(v);
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
function Editor({ initial }: { initial?: InternalIncident }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = Toast.useToastManager();
  const services = useQuery(servicesQuery);
  const [current, setCurrent] = useState(initial);
  const [title, setTitle] = useState(toPair(initial?.title));
  const [impact, setImpact] = useState(initial?.impact ?? "minor");
  const [affected, setAffected] = useState(initial?.affectedServiceIds ?? []);
  const [start, setStart] = useState(localDate(initial?.scheduledFor?.start));
  const [end, setEnd] = useState(localDate(initial?.scheduledFor?.end));
  const [body, setBody] = useState({ en: "", "zh-TW": "" });
  const [updateState, setUpdateState] = useState(
    initial?.impact === "maintenance" ? "scheduled" : "investigating",
  );
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const [validation, setValidation] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [confirmAction, setConfirmAction] = useState<(() => void) | null>(null);
  const mark = () => {
    dirtyRef.current = true;
    setDirty(true);
    setValidation(false);
  };
  const blocker = useBlocker({
    shouldBlockFn: () => dirtyRef.current,
    enableBeforeUnload: dirty,
    withResolver: true,
  });
  const mutation = useMutation({
    mutationFn: async (action: { kind: "save"; published: boolean } | { kind: "update" }) => {
      if (action.kind === "update")
        return addUpdate(
          current!.id,
          updateInputSchema.parse({ state: updateState, body, revision: current!.revision }),
        );
      const input = incidentInputSchema.parse({
        title,
        impact,
        affectedServiceIds: affected,
        published: action.published,
        revision: current?.revision,
        ...(impact === "maintenance"
          ? {
              scheduledFor: {
                start: new Date(start).toISOString(),
                end: new Date(end).toISOString(),
              },
            }
          : {}),
      });
      return saveIncident(input, current?.id);
    },
    onSuccess: (result, action) => {
      dirtyRef.current = false;
      setDirty(false);
      setSaveError(false);
      setCurrent(result);
      if (action.kind === "update") setBody({ en: "", "zh-TW": "" });
      client.setQueryData(incidentQuery(result.id).queryKey, result);
      void client.invalidateQueries({ queryKey: ["incidents"] });
      void client.invalidateQueries({ queryKey: ["services"] });
      toast.add({ title: text("saved") });
      if (!current)
        void navigate({ to: "/incidents/$id/", params: { id: result.id }, replace: true });
    },
    onError: () => {
      setSaveError(true);
    },
  });
  function save(published: boolean) {
    try {
      const scheduledFor =
        impact === "maintenance"
          ? { start: new Date(start).toISOString(), end: new Date(end).toISOString() }
          : undefined;
      incidentInputSchema.parse({
        title,
        impact,
        affectedServiceIds: affected,
        published,
        scheduledFor,
      });
    } catch {
      setValidation(true);
      return;
    }
    const action = () => mutation.mutate({ kind: "save", published });
    if (published || current?.published) setConfirmAction(() => action);
    else action();
  }
  function postUpdate() {
    if (
      !current ||
      !updateInputSchema.safeParse({ state: updateState, body, revision: current.revision }).success
    ) {
      setValidation(true);
      return;
    }
    const action = () => mutation.mutate({ kind: "update" });
    if (current.published || ["resolved", "completed"].includes(updateState))
      setConfirmAction(() => action);
    else action();
  }
  const states =
    impact === "maintenance"
      ? ["scheduled", "in_progress", "completed"]
      : ["investigating", "identified", "monitoring", "resolved"];
  return (
    <>
      <Link to="/incidents/" className="text-body text-blue underline">
        {text("incidents")}
      </Link>
      <h1 className="text-h1">{text(current ? "editIncident" : "newIncident")}</h1>
      {current && (
        <p className="font-mono text-body text-yellow">
          {text(current.published ? "published" : "draft")} · {text(current.state)}
        </p>
      )}
      <Form
        onSubmit={(event) => {
          event.preventDefault();
          save(current?.published ?? false);
        }}
        className="flex flex-col gap-6 rounded-lg border border-rule bg-surface p-6"
      >
        <Tabs.Root defaultValue="zh-TW">
          <Tabs.List className="mb-4 flex gap-2">
            {(["zh-TW", "en"] as const).map((lang) => (
              <Tabs.Tab
                key={lang}
                value={lang}
                className={buttonVariants("data-active:border-foreground")}
              >
                {text(lang === "en" ? "english" : "chinese")}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          {(["zh-TW", "en"] as const).map((lang) => (
            <Tabs.Panel key={lang} value={lang} keepMounted>
              <Field.Root className="flex flex-col gap-2">
                <Field.Label className="text-body">{text("title")}</Field.Label>
                <Input
                  value={title[lang]}
                  onValueChange={(v) => {
                    mark();
                    setTitle({ ...title, [lang]: v });
                  }}
                />
              </Field.Root>
            </Tabs.Panel>
          ))}
        </Tabs.Root>
        <SelectField
          label={text("impact")}
          value={impact}
          options={["minor", "major", "critical", "maintenance"].map((v) => ({
            value: v,
            label: text(v),
          }))}
          onChange={(v) => {
            mark();
            setImpact(v as typeof impact);
            setUpdateState(v === "maintenance" ? "scheduled" : "investigating");
          }}
        />
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-body">{text("affected")}</legend>
          <QueryState
            pending={services.isPending}
            error={services.error}
            retry={() => void services.refetch()}
          />
          {services.data?.items.map((s) => (
            <CheckField
              key={s.id}
              label={localized(s.name)}
              checked={affected.includes(s.id)}
              onChange={(checked) => {
                mark();
                setAffected(checked ? [...affected, s.id] : affected.filter((id) => id !== s.id));
              }}
            />
          ))}
        </fieldset>
        {impact === "maintenance" && (
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { key: "start", value: start, setter: setStart },
              { key: "end", value: end, setter: setEnd },
            ].map((f) => (
              <Field.Root key={f.key} className="flex flex-col gap-2">
                <Field.Label className="text-body">{text(f.key)}</Field.Label>
                <Input
                  type="datetime-local"
                  value={f.value}
                  onValueChange={(v) => {
                    mark();
                    f.setter(v);
                  }}
                />
              </Field.Root>
            ))}
          </div>
        )}
        {validation && (
          <p className="text-body text-red" role="alert">
            {text("validation")}
          </p>
        )}
        {saveError && (
          <p className="text-body text-red" role="alert">
            {text("saveError")}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={mutation.isPending}>
            {text(current ? "save" : "saveDraft")}
          </Button>
          {current && !current.published && (
            <Button
              type="button"
              className="border-green text-green"
              disabled={mutation.isPending}
              onClick={() => save(true)}
            >
              {text("publish")}
            </Button>
          )}
        </div>
      </Form>
      {current && (
        <section className="flex flex-col gap-6">
          <h2 className="text-h2">{text("addUpdate")}</h2>
          <SelectField
            label={text("state")}
            value={updateState}
            onChange={(v) => {
              mark();
              setUpdateState(v);
            }}
            options={states.map((v) => ({ value: v, label: text(v) }))}
          />
          <Tabs.Root defaultValue="zh-TW">
            <Tabs.List className="mb-4 flex gap-2">
              {(["zh-TW", "en"] as const).map((lang) => (
                <Tabs.Tab
                  key={lang}
                  value={lang}
                  className={buttonVariants("data-active:border-foreground")}
                >
                  {text(lang === "en" ? "english" : "chinese")}
                </Tabs.Tab>
              ))}
            </Tabs.List>
            {(["zh-TW", "en"] as const).map((lang) => (
              <Tabs.Panel key={lang} value={lang} keepMounted>
                <Tabs.Root defaultValue="write">
                  <Tabs.List className="mb-4 flex gap-2">
                    {["write", "preview"].map((v) => (
                      <Tabs.Tab
                        key={v}
                        value={v}
                        className={buttonVariants("data-active:border-foreground")}
                      >
                        {text(v)}
                      </Tabs.Tab>
                    ))}
                  </Tabs.List>
                  <Tabs.Panel value="write" keepMounted>
                    <Field.Root className="flex flex-col gap-2">
                      <Field.Label className="text-body">{text("body")}</Field.Label>
                      <TextArea
                        value={body[lang]}
                        onChange={(e) => {
                          mark();
                          setBody({ ...body, [lang]: e.target.value });
                        }}
                      />
                    </Field.Root>
                  </Tabs.Panel>
                  <Tabs.Panel value="preview">
                    <div className="min-h-40 rounded-md border border-rule bg-surface p-4">
                      <IncidentMarkdown>{body[lang]}</IncidentMarkdown>
                    </div>
                  </Tabs.Panel>
                </Tabs.Root>
              </Tabs.Panel>
            ))}
          </Tabs.Root>
          <Button disabled={mutation.isPending} onClick={postUpdate} className="self-start">
            {text("addUpdate")}
          </Button>
          <h2 className="text-h2">{text("timeline")}</h2>
          {[...current.updates].reverse().map((u, i) => (
            <article key={`${u.at}-${i}`} className="flex flex-col gap-3 border-l border-rule pl-5">
              <p className="text-body">
                {text(u.state)} ·{" "}
                <time dateTime={u.at} className="font-mono text-caption text-gray">
                  {date(u.at)}
                </time>
              </p>
              <IncidentMarkdown>{localized(u.body)}</IncidentMarkdown>
            </article>
          ))}
        </section>
      )}
      <ConfirmDialog
        open={!!confirmAction}
        onOpenChange={(v) => {
          if (!v) setConfirmAction(null);
        }}
        title={text("confirmTitle")}
        description={text("confirmDescription")}
        confirm={text("confirm")}
        cancel={text("cancel")}
        onConfirm={() => confirmAction?.()}
      />
      <ConfirmDialog
        open={blocker.status === "blocked"}
        onOpenChange={(v) => {
          if (!v) blocker.reset?.();
        }}
        title={text("discardTitle")}
        description={text("discardDescription")}
        confirm={text("discard")}
        cancel={text("cancel")}
        onConfirm={() => {
          dirtyRef.current = false;
          blocker.proceed?.();
        }}
      />
    </>
  );
}

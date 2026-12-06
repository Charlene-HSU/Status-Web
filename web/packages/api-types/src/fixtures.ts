import type { Day, Incident, Status, Summary } from "./index";

export function makeDays(now = new Date()): Day[] {
  const today = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Taipei" }));
  return Array.from({ length: 90 }, (_, i) => {
    const day = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - 89 + i));
    return {
      date: day.toISOString().slice(0, 10),
      uptime: i < 3 ? null : 1,
      worst: i < 3 ? null : "operational",
      incidentIds: [],
    };
  });
}
export function makeIncident(index = 0, now = new Date()): Incident {
  return {
    id: `incident-${index}`,
    title: { en: "Intermittent service availability", "zh-TW": "服務間歇性中斷" },
    impact: "minor",
    state: "resolved",
    affectedServiceIds: ["website"],
    startedAt: new Date(+now - (index + 1) * 86400000).toISOString(),
    resolvedAt: new Date(+now - (index + 1) * 86400000 + 3600000).toISOString(),
    updates: [
      {
        at: new Date(+now - (index + 1) * 86400000 + 3600000).toISOString(),
        state: "resolved",
        body: {
          en: "Service has recovered. We are continuing to monitor availability.",
          "zh-TW": "服務已恢復，將持續觀察運作狀況。",
        },
      },
    ],
  };
}
export function makeSummary(scenario = "default", now = new Date()): Summary {
  const states: Status[] = [
    "operational",
    "degraded",
    "partial_outage",
    "major_outage",
    "maintenance",
    "unknown",
  ];
  const status: Status = states.includes(scenario as Status)
    ? (scenario as Status)
    : scenario === "incident"
      ? "partial_outage"
      : "operational";
  const incident = {
    ...makeIncident(0, now),
    id: "incident-active",
    state: "monitoring" as const,
    resolvedAt: null,
  };
  const maintenance: Incident = {
    ...makeIncident(30, now),
    id: "maintenance-1",
    title: { en: "Routine service maintenance", "zh-TW": "例行服務維護" },
    impact: "maintenance",
    state: "scheduled",
    resolvedAt: null,
    scheduledFor: {
      start: new Date(+now + 86400000).toISOString(),
      end: new Date(+now + 90000000).toISOString(),
    },
    updates: [],
  };
  return {
    generatedAt: new Date(+now - (scenario === "stale" ? 900000 : 0)).toISOString(),
    overall: status,
    groups: [
      {
        id: "services",
        name: { en: "Services", "zh-TW": "服務" },
        services: [
          {
            id: "website",
            name: { en: "Website", "zh-TW": "網站" },
            description: { en: "The public website.", "zh-TW": "公開網站。" },
            url: "https://wowkfccc.link",
            status,
            uptime90d: scenario === "unknown" ? null : 0.99996,
            days: makeDays(now),
          },
          {
            id: "storage",
            name: { en: "File storage", "zh-TW": "檔案儲存" },
            status: "operational",
            uptime90d: 1,
            days: makeDays(now),
          },
          {
            id: "automation",
            name: { en: "Automation", "zh-TW": "自動化服務" },
            status: "operational",
            uptime90d: 1,
            days: makeDays(now),
          },
        ],
      },
    ],
    activeIncidents: scenario === "incident" ? [incident] : [],
    maintenance: [maintenance],
  };
}

import { CircleAlert, CircleCheck, CircleHelp, CircleMinus, CircleX, Wrench } from "lucide-react";
import type { Status } from "@status-web/api-types";

export const statusOrder: Status[] = [
  "major_outage",
  "partial_outage",
  "degraded",
  "unknown",
  "maintenance",
  "operational",
];
export const statusMeta = {
  operational: { icon: CircleCheck, color: "text-green", background: "bg-green" },
  degraded: { icon: CircleAlert, color: "text-yellow", background: "bg-yellow" },
  partial_outage: { icon: CircleMinus, color: "text-red", background: "bg-red" },
  major_outage: { icon: CircleX, color: "text-red", background: "bg-red" },
  maintenance: { icon: Wrench, color: "text-blue", background: "bg-blue" },
  unknown: { icon: CircleHelp, color: "text-gray", background: "bg-gray" },
} as const;

export function k8sStatus(state: string): Status {
  if (["Ready", "Running", "Available"].includes(state)) return "operational";
  if (["Progressing", "Pending", "Degraded"].includes(state)) return "degraded";
  if (["NotReady", "CrashLoopBackOff", "Failed", "Unavailable"].includes(state))
    return "major_outage";
  return "unknown";
}

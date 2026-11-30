import type { RiskLevel } from "@/lib/prism3";
import { RISK_LABELS } from "@/lib/prism3";

export function riskLabel(r: RiskLevel): string {
  return RISK_LABELS[r];
}

export function riskBadgeClass(r: RiskLevel): string {
  switch (r) {
    case "low":
      return "bg-success text-success-foreground hover:bg-success";
    case "moderate":
      return "bg-warning text-warning-foreground hover:bg-warning";
    case "high":
      return "bg-destructive text-destructive-foreground hover:bg-destructive";
    case "very_high":
      return "bg-critical text-critical-foreground hover:bg-critical";
  }
}

export function riskDotClass(r: RiskLevel): string {
  switch (r) {
    case "low":
      return "bg-success";
    case "moderate":
      return "bg-warning";
    case "high":
      return "bg-destructive";
    case "very_high":
      return "bg-critical";
  }
}

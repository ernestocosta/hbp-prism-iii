import { Info } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { RiskLevel } from "@/lib/prism3";
import { RISK_LABELS, RISK_RANGES } from "@/lib/prism3";
import { riskDotClass } from "./risk-utils";

const LEVELS: RiskLevel[] = ["low", "moderate", "high", "very_high"];

export function RiskLegend() {
  return (
    <Card className="border-border/70 print:hidden">
      <CardHeader className="border-b border-border/60 px-4 py-2.5">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Info className="h-4 w-4 text-primary" /> Faixas de risco
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 px-4 py-3 text-xs text-muted-foreground">
        {LEVELS.map((level) => (
          <div key={level} className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${riskDotClass(level)}`} />
              <span className="text-foreground">{RISK_LABELS[level]}</span>
            </div>
            <span className="tabular-nums">{RISK_RANGES[level]}</span>
          </div>
        ))}
        <p className="border-t border-border/60 pt-2 text-[10px] italic">
          Faixas institucionais sobre a probabilidade de óbito (não fazem parte do PRISM). Validar com a equipe
          da UTIP.
        </p>
      </CardContent>
    </Card>
  );
}

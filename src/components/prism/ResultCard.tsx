import { Download, FilePlus2, Printer } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { PRISM_MAX_SCORE, PRISM_VARIABLE_COUNT, type PrismResult } from "@/lib/prism3";
import { riskBadgeClass, riskLabel } from "./risk-utils";

interface ResultCardProps {
  id: string;
  result: PrismResult | null;
  calculatedAt?: string;
  observations: string;
  onPrint: () => void;
  onExportPdf: () => void;
  onReset: () => void;
}

export function ResultCard({ id, result, calculatedAt, observations, onPrint, onExportPdf, onReset }: ResultCardProps) {
  const disabled = !result;
  const altered = result?.breakdown.filter((b) => b.altered) ?? [];
  const normal = result?.breakdown.filter((b) => !b.altered) ?? [];

  return (
    <Card id={id} className="overflow-hidden border-border/70 shadow-sm">
      <CardHeader className="border-b border-border/60 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-semibold">Resultado</CardTitle>
            <CardDescription className="text-[11px]">
              {calculatedAt ? `Calculado em ${calculatedAt}` : "Preencha o formulário e clique em Calcular"}
            </CardDescription>
          </div>
          {result && <Badge className={riskBadgeClass(result.risk)}>{riskLabel(result.risk)}</Badge>}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 px-4 py-4">
        {!result ? (
          <div className="rounded-md border border-dashed border-border bg-muted/30 p-6 text-center text-xs text-muted-foreground">
            Preencha os campos obrigatórios e clique em <strong>Calcular</strong> para ver o resultado.
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border/60 bg-card p-3">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Escore PRISM III</div>
                <div className="mt-0.5 text-4xl font-extrabold tabular-nums text-primary">{result.total}</div>
                <div className="text-[11px] text-muted-foreground">de {PRISM_MAX_SCORE} pontos possíveis</div>
              </div>
              <div className="rounded-lg border border-border/60 bg-card p-3 sm:col-span-2">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Probabilidade estimada de óbito
                </div>
                <div className="mt-0.5 text-2xl font-bold tabular-nums text-foreground">{result.mortalityEstimate}</div>
                <Progress value={Math.min(100, result.mortalityProbability * 100)} className="mt-2 h-1.5" />
                <div className="mt-1 flex justify-between text-[9px] text-muted-foreground">
                  <span>0%</span>
                  <span>25%</span>
                  <span>50%</span>
                  <span>75%</span>
                  <span>100%</span>
                </div>
              </div>
            </div>

            {result.informedVariables < PRISM_VARIABLE_COUNT && (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                {result.informedVariables} de {PRISM_VARIABLE_COUNT} variáveis informadas. As não informadas foram
                consideradas normais (0 ponto).
              </p>
            )}

            <div className="rounded-md border border-border/60 bg-muted/40 p-3">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Interpretação
              </div>
              <p className="text-xs text-foreground">{result.interpretation}</p>
            </div>

            <div>
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Contribuição por variável
              </div>
              {result.breakdown.length === 0 ? (
                <p className="rounded-md border border-dashed border-border bg-muted/30 p-3 text-center text-xs text-muted-foreground">
                  Nenhuma variável informada.
                </p>
              ) : (
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {[...altered, ...normal].map((item) => (
                    <div
                      key={item.key}
                      className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-xs ${
                        item.altered ? "border-warning/50 bg-warning/10" : "border-border/60 bg-card"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">{item.label}</div>
                        <div className="truncate text-[11px] text-muted-foreground">{item.value}</div>
                      </div>
                      <span
                        className={`ml-2 shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                          item.altered ? "bg-warning/20 text-warning-foreground" : "bg-success/15 text-success"
                        }`}
                      >
                        {item.altered ? `+${item.points}` : "0"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {observations && (
              <div className="rounded-md border border-border/60 bg-card p-3 text-xs">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Observações clínicas
                </div>
                <p className="whitespace-pre-wrap text-foreground">{observations}</p>
              </div>
            )}
          </>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end print:hidden">
          <Button variant="ghost" size="sm" onClick={onReset} className="gap-1.5">
            <FilePlus2 className="h-3.5 w-3.5" /> Nova avaliação
          </Button>
          <Button variant="outline" size="sm" onClick={onPrint} className="gap-1.5" disabled={disabled}>
            <Printer className="h-3.5 w-3.5" /> Imprimir
          </Button>
          <Button size="sm" onClick={onExportPdf} className="gap-1.5" disabled={disabled}>
            <Download className="h-3.5 w-3.5" /> Exportar PDF
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

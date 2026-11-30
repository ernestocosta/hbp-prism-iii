import { History, Loader2, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCreatedAt, type Assessment } from "@/lib/assessment";
import { MODEL_VERSION } from "@/lib/prism3";
import { riskBadgeClass, riskLabel } from "./risk-utils";

interface AssessmentHistoryProps {
  patientId: string;
  entries: Assessment[];
  loading: boolean;
  error: string | null;
  onOpen: (entry: Assessment) => void;
  onRemove: (entry: Assessment) => void;
}

/** Histórico de avaliações do atendimento informado (vindo da API/PostgreSQL). */
export function AssessmentHistory({ patientId, entries, loading, error, onOpen, onRemove }: AssessmentHistoryProps) {
  return (
    <Card className="border-border/70">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/60 px-4 py-2.5">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <History className="h-4 w-4 text-primary" /> Histórico
        </CardTitle>
        {patientId && (
          <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] text-primary">
            Atend. {patientId}
          </span>
        )}
      </CardHeader>
      <CardContent className="space-y-1.5 px-3 py-3">
        {!patientId ? (
          <p className="py-3 text-center text-[11px] text-muted-foreground">
            Informe o nº do atendimento para ver as avaliações anteriores.
          </p>
        ) : loading ? (
          <p className="flex items-center justify-center gap-2 py-3 text-[11px] text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando…
          </p>
        ) : error ? (
          <p className="py-3 text-center text-[11px] text-destructive">{error}</p>
        ) : entries.length === 0 ? (
          <p className="py-3 text-center text-[11px] text-muted-foreground">
            Nenhuma avaliação salva para este atendimento.
          </p>
        ) : (
          entries.map((entry) => {
            const legacy = entry.result?.modelVersion !== MODEL_VERSION;
            return (
              <div
                key={entry.id}
                className="group rounded-md border border-border/60 bg-card px-3 py-2 text-xs transition-colors hover:bg-accent/40"
              >
                <button
                  type="button"
                  onClick={() => onOpen(entry)}
                  disabled={legacy}
                  className="block w-full text-left disabled:cursor-default"
                  title={legacy ? "Avaliação do modelo antigo — apenas consulta" : "Abrir esta avaliação no formulário"}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold tabular-nums">{entry.result.total} pts</span>
                    <Badge className={`text-[10px] ${riskBadgeClass(entry.result.risk)}`}>
                      {riskLabel(entry.result.risk)}
                    </Badge>
                  </div>
                  <div className="mt-0.5 tabular-nums text-[11px] text-muted-foreground">
                    {formatCreatedAt(entry.createdAt)}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {entry.createdBy?.name ?? "Usuário não identificado"}
                    {entry.createdBy?.council && <span className="ml-1 opacity-80">· {entry.createdBy.council}</span>}
                  </div>
                  <div className="mt-0.5 text-[10px] text-muted-foreground">
                    Óbito estimado: <span className="tabular-nums">{entry.result.mortalityEstimate}</span>
                    {legacy && <span className="ml-1 italic">(modelo antigo)</span>}
                  </div>
                </button>
                <div className="mt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => onRemove(entry)}
                    className="inline-flex items-center gap-1 text-[10px] text-muted-foreground opacity-70 hover:text-destructive hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" /> Excluir
                  </button>
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}

import { AlertTriangle, Database, Loader2 } from "lucide-react";
import type { MvExameKey, MvPrismData, MvStatus } from "@/lib/mv-service";
import { describeAge, formatLocal } from "@/lib/age";

interface MvSummaryProps {
  status: MvStatus | "idle" | "loading";
  data: MvPrismData | null;
  message?: string;
}

const EXAM_LABELS: [MvExameKey, string][] = [
  ["potassio", "potássio"],
  ["calcio", "cálcio"],
  ["glicose", "glicose"],
  ["bilirrubina", "bilirrubina"],
  ["paco2", "PaCO₂"],
  ["bicarbonato", "bicarbonato"],
];

const EXAM_NAME: Record<MvExameKey, string> = {
  potassio: "potássio",
  calcio: "cálcio",
  glicose: "glicose",
  bilirrubina: "bilirrubina",
  paco2: "PaCO₂",
  pao2: "PaO₂",
  bicarbonato: "bicarbonato",
};

const fmtN = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** Resumo do que foi lido do Soul MV, logo abaixo do nº do atendimento. */
export function MvSummary({ status, data, message }: MvSummaryProps) {
  if (status === "idle" || status === "off") return null;

  if (status === "loading") {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> Buscando dados no MV…
      </p>
    );
  }

  if (status === "notfound") {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-700">
        <AlertTriangle className="h-3 w-3" /> Atendimento não encontrado no MV. Confira o número.
      </p>
    );
  }

  if (status === "error" || !data) {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <AlertTriangle className="h-3 w-3" /> Não foi possível consultar o MV
        {message ? ` (${message})` : ""}. Preencha manualmente.
      </p>
    );
  }

  const idade = describeAge(data.idadeDias, data.idadeMeses);
  const anos = data.idadeMeses !== null ? Math.floor(data.idadeMeses / 12) : null;
  const s = data.sinais;
  const ex = data.exames;
  const pao2 = ex?.pao2;
  const jEx = data.janelaExames;
  const janelaExames = jEx?.inicio ? `${formatLocal(jEx.inicio)} – ${formatLocal(jEx.fim)}` : "";
  const examesNaJanela = EXAM_LABELS.filter(([k]) => ex?.[k]);
  const fora = ex?.foraJanela;
  const pendentes = ex?.pendentes ?? 0;

  return (
    <div className="mt-2 rounded-md border border-sky-200 bg-white px-3 py-2 text-[11px] text-muted-foreground">
      <div className="mb-1 flex items-center gap-1.5 font-semibold text-sky-800">
        <Database className="h-3.5 w-3.5" />
        Dados do MV
        <span className="rounded bg-sky-100 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-sky-700">
          MV
        </span>
      </div>
      <ul className="space-y-0.5">
        {idade && (
          <li>
            Idade na admissão: <strong className="text-foreground">{idade}</strong>
          </li>
        )}
        {data.entradaUtip ? (
          <li>
            Entrada na UTIP: <strong className="text-foreground tabular-nums">{formatLocal(data.janela.inicio)}</strong>
            {data.entradaUtip.veioDe ? ` · veio de ${data.entradaUtip.veioDe}` : " · internação direta"}
            {data.entradaUtip.readmissao && <span className="font-medium text-amber-700"> · readmissão na UTIP</span>}
          </li>
        ) : (
          <li className="text-amber-700">
            Sem movimentação para a UTIP neste atendimento — janela a partir da abertura do atendimento (aproximada).
          </li>
        )}
        {s && s.coletas > 0 && (
          <li>
            Sinais vitais: <strong className="text-foreground">primeira aferição após a entrada</strong>
            {s.primeira ? (
              <>
                {" "}
                (<span className="tabular-nums">{formatLocal(s.primeira)}</span>)
              </>
            ) : null}
          </li>
        )}
        {s && s.coletas === 0 && (
          <li className="text-amber-700">
            Nenhum sinal vital registrado no PEP nas 24 h após a entrada — preencha manualmente.
          </li>
        )}
        {s && s.descartados > 0 && (
          <li className="font-medium text-amber-700">
            {s.descartados} {s.descartados === 1 ? "valor descartado" : "valores descartados"} por estar fora da faixa
            plausível (provável erro de digitação) — confira no PEP.
          </li>
        )}
        {ex && (
          <li>
            Exames ({janelaExames ? <span className="tabular-nums">{janelaExames}</span> : "24 h"}):{" "}
            {examesNaJanela.length > 0 ? (
              <span className="text-foreground">{examesNaJanela.map(([, l]) => l).join(", ")}</span>
            ) : (
              <span className="text-amber-700">nenhum resultado de laboratório/gasometria nessa janela</span>
            )}
          </li>
        )}
        {ex && examesNaJanela.length === 0 && !pao2 && fora && (
          <li className="font-medium text-amber-700">
            Há {fora.n} {fora.n === 1 ? "resultado" : "resultados"} ({fora.variaveis.map((k) => EXAM_NAME[k]).join(", ")})
            fora da janela, colhido(s) em {formatLocal(fora.primeira)}
            {fora.ultima && fora.ultima !== fora.primeira ? ` – ${formatLocal(fora.ultima)}` : ""} — não foram usados.
            Confira no PEP se valem para a admissão.
          </li>
        )}
        {pendentes > 0 && (
          <li className="font-medium text-amber-700">
            {pendentes} {pendentes === 1 ? "exame pedido" : "exames pedidos"} na janela ainda sem resultado liberado no
            laboratório — reabra a calculadora depois da liberação ou preencha manualmente.
          </li>
        )}
        {pao2 && (
          <li className="font-medium text-sky-800">
            PaO₂ da gasometria arterial:{" "}
            {pao2.max === pao2.min ? fmtN(pao2.min) : `${fmtN(pao2.min)} a ${fmtN(pao2.max)}`} mmHg (
            {formatLocal(pao2.primeira)}) — divida pela FiO₂ (ex.: 0,4) e informe em PaO₂/FiO₂.
          </li>
        )}
        {ex && (ex.descartados ?? 0) > 0 && (
          <li className="font-medium text-amber-700">
            {ex.descartados} resultado(s) de exame descartado(s) por estar fora da faixa plausível — confira no PEP.
          </li>
        )}
        {anos !== null && anos >= 18 && (
          <li className="font-medium text-amber-700">
            Paciente com {anos} anos — o PRISM é validado para menores de 18 anos.
          </li>
        )}
      </ul>
      <p className="mt-1 text-[10px]">
        Vêm do MV: faixa etária, PAS, PAD, FC e FR (primeira aferição na admissão), potássio, cálcio total, glicose
        (laboratório, gasometria ou capilar), bilirrubina total, PaCO₂ e bicarbonato (valor mais crítico nas 24 h,
        incluindo exames colhidos até {jEx?.horasAntes ?? 2} h antes da entrada, ex.: no PS). Ficam manuais: PaO₂/FiO₂
        (a FiO₂ não é registrada no MV), TP/TTPa, Glasgow e pupilas. Campos com selo MV foram preenchidos
        automaticamente; ao editar, o selo some.
      </p>
    </div>
  );
}

/**
 * Dados de-identificados do Soul MV para pré-preencher o PRISM
 * (rota /api/mv/prism/:cd). Datas em "YYYY-MM-DDTHH:mm", hora de Belém.
 * Sinais vitais: PRIMEIRA aferição após a entrada na UTIP (avaliação da admissão).
 * Exames: 24 h a partir da entrada (aceita coleta até algumas horas antes, ex.: no PS).
 */
/** Resumo de um exame na janela: menor e maior valor, quantidade e horários. */
export interface MvExame {
  min: number;
  max: number;
  n: number;
  primeira: string | null;
  ultima: string | null;
  /** "laboratório", "gasometria", "glicemia capilar". */
  fontes: string[];
  /** Algum resultado colhido antes da entrada na UTIP (ex.: no PS, já na chegada). */
  antesDaEntrada?: boolean;
  /** Algum resultado de outro atendimento do mesmo paciente (ex.: atendimento do PS). */
  outroAtendimento?: boolean;
}

export type MvExameKey = "potassio" | "calcio" | "bilirrubina" | "glicose" | "paco2" | "pao2" | "bicarbonato";

/** Primeiro registro de um sinal vital após a entrada na UTIP. */
export interface MvSinal {
  valor: number | null;
  coleta: string | null;
}

export interface MvPrismData {
  atendimento: string;
  idadeDias: number | null;
  /** Meses (com fração) na data de entrada na UTIP. */
  idadeMeses: number | null;
  janela: { inicio: string | null; fim: string | null; aproximada: boolean };
  /** Janela usada para os exames (começa `horasAntes` antes da entrada). */
  janelaExames?: { inicio: string | null; fim: string | null; horasAntes: number } | null;
  /** null = sem movimentação para a UTIP no atendimento. */
  entradaUtip: { tipo: string; veioDe: string | null; readmissao: boolean } | null;
  sinais: {
    pas: MvSinal | null;
    pad: MvSinal | null;
    fc: MvSinal | null;
    fr: MvSinal | null;
    descartados: number;
    coletas: number;
    primeira: string | null;
    ultima: string | null;
  } | null;
  /** Exames na janela (null = consulta falhou; campos ausentes = sem resultado). */
  exames?:
    | (Partial<Record<MvExameKey, MvExame>> & {
        descartados?: number;
        /** Resultados encontrados fora da janela (até 72 h antes/depois) — só aviso, não preenchem. */
        foraJanela?: { n: number; primeira: string | null; ultima: string | null; variaveis: MvExameKey[] } | null;
        /** Exames do escore pedidos na janela e ainda sem resultado liberado. */
        pendentes?: number;
      })
    | null;
}

export type MvStatus = "ok" | "notfound" | "off" | "error";

export interface MvResult {
  status: MvStatus;
  data: MvPrismData | null;
  message?: string;
}

export const mvService = {
  /**
   * Atendimento do último prontuário aberto no PEP a partir deste computador
   * (rota /api/mv/atendimento-atual). Nunca lança erro: null = preencher manualmente.
   */
  async getAtendimentoAtual(): Promise<{ atendimento: string; em: string } | null> {
    try {
      const res = await fetch("/api/mv/atendimento-atual", { cache: "no-store" });
      if (!res.ok) return null;
      const body = (await res.json()) as { atendimento?: string | null; em?: string | null };
      if (!body.atendimento || !/^\d{1,12}$/.test(String(body.atendimento))) return null;
      return { atendimento: String(body.atendimento), em: body.em || "" };
    } catch {
      return null;
    }
  },

  /** Nunca lança erro: a tela continua funcionando no modo manual. */
  async getPrismData(cdAtendimento: string): Promise<MvResult> {
    try {
      const res = await fetch(`/api/mv/prism/${encodeURIComponent(cdAtendimento)}`, { cache: "no-store" });
      if (res.status === 503) return { status: "off", data: null };
      if (res.status === 404) return { status: "notfound", data: null };
      if (!res.ok) {
        let message = `Erro ${res.status}`;
        try {
          const body = await res.json();
          if (body?.error) message = body.error;
        } catch {
          // sem JSON
        }
        return { status: "error", data: null, message };
      }
      return { status: "ok", data: (await res.json()) as MvPrismData };
    } catch {
      return { status: "error", data: null, message: "Sem conexão com a API." };
    }
  },
};

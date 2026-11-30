/**
 * Escore PRISM (Pediatric Risk of Mortality) — versão da calculadora Neoped,
 * referência indicada pela equipe médica da UTIP.
 *
 * 14 variáveis fisiológicas, duas faixas etárias (< 1 ano / ≥ 1 ano), usando o
 * valor mais crítico de cada uma nas primeiras 24 horas de internação na UTI.
 * Tabela de pontuação: Pollack MM, Ruttimann UE, Getson PR. Pediatric risk of
 * mortality (PRISM) score. Crit Care Med. 1988;16(11):1110-1116.
 *
 * Diferença em relação à tabela de 1988, mantida igual ao Neoped: potássio
 * entre 3,0 e 3,5 mEq/L = 0 ponto (na tabela original seria 1 ponto).
 * PENDENTE DE VALIDAÇÃO com a médica responsável.
 *
 * Probabilidade de óbito (igual ao Neoped): logit = −5,40 + 0,16 × escore.
 *
 * Variáveis não informadas são consideradas normais (0 ponto).
 * Ferramenta de apoio à decisão — não substitui o julgamento clínico.
 */

export const MODEL_VERSION = "prism-neoped@4";

/** Faixas etárias do formulário (as mesmas da versão anterior da calculadora). */
export type AgeGroup = "neo_lt14d" | "neo_14d_1m" | "infant" | "child" | "adolescent";

/** Faixa usada na pontuação (Neoped): < 1 ano / ≥ 1 ano. */
export type ScoreAge = "lt1y" | "ge1y";

/** 0 dias a < 12 meses → < 1 ano; 1 ano ou mais → ≥ 1 ano. */
export function scoreAge(age: AgeGroup): ScoreAge {
  return age === "child" || age === "adolescent" ? "ge1y" : "lt1y";
}

/** Reação pupilar (3 opções, como no Neoped). */
export type PupilReaction = "normal" | "unequal_dilated" | "fixed_dilated";

export type RiskLevel = "low" | "moderate" | "high" | "very_high";

export interface PrismInput {
  ageGroup: AgeGroup;

  // Sinais vitais
  sbp?: number; // PA sistólica, mmHg
  dbp?: number; // PA diastólica, mmHg
  hr?: number; // FC, bpm
  rr?: number; // FR, irpm (0 = apneia)

  // Respiratório
  pfRatio?: number; // PaO₂/FiO₂, mmHg
  paco2?: number; // mmHg

  // Laboratório
  coagRatio?: number; // TP/TTPa — razão paciente/controle
  bilirubin?: number; // bilirrubina total, mg/dL
  potassium?: number; // mEq/L
  calcium?: number; // mg/dL
  glucose?: number; // mg/dL
  bicarbonate?: number; // mEq/L

  // Neurológico
  glasgow?: number;
  pupils?: PupilReaction;
}

export interface PrismBreakdownItem {
  key: string;
  label: string;
  /** Valor informado, formatado para exibição. */
  value: string;
  points: number;
  altered: boolean;
}

export interface PrismResult {
  modelVersion: string;
  total: number;
  breakdown: PrismBreakdownItem[];
  risk: RiskLevel;
  mortalityProbability: number; // 0..1
  mortalityEstimate: string;
  interpretation: string;
  /** Quantas das 14 variáveis foram informadas. */
  informedVariables: number;
}

export const PRISM_VARIABLE_COUNT = 14;
export const PRISM_MAX_SCORE = 76;

export const AGE_GROUP_LABELS: Record<AgeGroup, string> = {
  neo_lt14d: "0 a 13 dias",
  neo_14d_1m: "14 dias a < 1 mês",
  infant: "1 a < 12 meses",
  child: "1 a 12 anos",
  adolescent: "> 12 anos",
};

export const SCORE_AGE_LABELS: Record<ScoreAge, string> = {
  lt1y: "< 1 ano",
  ge1y: "≥ 1 ano",
};

export const PUPIL_LABELS: Record<PupilReaction, string> = {
  normal: "Normais (isocóricas e fotorreagentes)",
  unequal_dilated: "Anisocóricas ou dilatadas",
  fixed_dilated: "Fixas e dilatadas",
};

export const RISK_LABELS: Record<RiskLevel, string> = {
  low: "Baixo Risco",
  moderate: "Moderado Risco",
  high: "Alto Risco",
  very_high: "Muito Alto Risco",
};

/**
 * Faixas de risco por probabilidade de óbito. NÃO fazem parte do PRISM —
 * são faixas institucionais para leitura rápida e precisam ser validadas
 * pela equipe médica da UTIP.
 */
export const RISK_THRESHOLDS = { moderate: 0.05, high: 0.15, very_high: 0.3 };

export const RISK_RANGES: Record<RiskLevel, string> = {
  low: "< 5%",
  moderate: "5% – < 15%",
  high: "15% – < 30%",
  very_high: "≥ 30%",
};

function classifyRisk(p: number): RiskLevel {
  if (p >= RISK_THRESHOLDS.very_high) return "very_high";
  if (p >= RISK_THRESHOLDS.high) return "high";
  if (p >= RISK_THRESHOLDS.moderate) return "moderate";
  return "low";
}

function interpretationFor(risk: RiskLevel): string {
  switch (risk) {
    case "low":
      return "Baixa probabilidade estimada de óbito. Manter monitorização padrão de UTI pediátrica e reavaliação clínica frequente.";
    case "moderate":
      return "Probabilidade moderada. Monitorização contínua, reavaliação seriada e atenção a sinais de deterioração clínica.";
    case "high":
      return "Alta probabilidade estimada de óbito. Considerar intensificação do suporte, discussão multidisciplinar e comunicação com a família.";
    case "very_high":
      return "Probabilidade muito alta. Recomenda-se reavaliação multidisciplinar imediata, intensificação máxima do suporte e comunicação ativa com a família.";
  }
}

export function fmt(n: number, unit?: string, decimals = 2): string {
  const s = Number.isInteger(n)
    ? n.toLocaleString("pt-BR")
    : n.toLocaleString("pt-BR", { maximumFractionDigits: decimals });
  return unit ? `${s} ${unit}` : s;
}

// ---------------------------------------------------------------------------
// Pontuação por variável
// ---------------------------------------------------------------------------

/** PA sistólica — < 1 ano: 130–160 / 55–65 = 2; > 160 / 40–54 = 6; < 40 = 7. ≥ 1 ano: 150–200 / 65–75 = 2; > 200 / 50–64 = 6; < 50 = 7. */
export function scoreSbp(v: number, age: ScoreAge): number {
  const [crit, low, lowMild, highMild, high] = age === "lt1y" ? [40, 55, 65, 130, 160] : [50, 65, 75, 150, 200];
  if (v < crit) return 7;
  if (v < low) return 6;
  if (v <= lowMild) return 2;
  if (v > high) return 6;
  if (v >= highMild) return 2;
  return 0;
}

/** PA diastólica > 110 = 6 (todas as idades). */
export function scoreDbp(v: number): number {
  return v > 110 ? 6 : 0;
}

/** FC — < 1 ano: > 160 ou < 90 = 4. ≥ 1 ano: > 150 ou < 80 = 4. */
export function scoreHr(v: number, age: ScoreAge): number {
  const [low, high] = age === "lt1y" ? [90, 160] : [80, 150];
  return v > high || v < low ? 4 : 0;
}

/** FR — < 1 ano: 61–90 = 1; > 90 ou apneia = 5. ≥ 1 ano: 51–70 = 1; > 70 ou apneia = 5. */
export function scoreRr(v: number, age: ScoreAge): number {
  if (v === 0) return 5; // apneia
  const [mild, high] = age === "lt1y" ? [61, 90] : [51, 70];
  if (v > high) return 5;
  if (v >= mild) return 1;
  return 0;
}

/** PaO₂/FiO₂: 200–300 = 2; < 200 = 3. */
export function scorePf(v: number): number {
  if (v < 200) return 3;
  if (v <= 300) return 2;
  return 0;
}

/** PaCO₂: 51–65 = 1; > 65 = 5. */
export function scorePaco2(v: number): number {
  if (v > 65) return 5;
  if (v >= 51) return 1;
  return 0;
}

/** Glasgow < 8 = 6. */
export function scoreGlasgow(v: number): number {
  return v < 8 ? 6 : 0;
}

/** Pupilas: anisocóricas ou dilatadas = 4; fixas e dilatadas = 10. */
export function scorePupils(p: PupilReaction): number {
  return p === "fixed_dilated" ? 10 : p === "unequal_dilated" ? 4 : 0;
}

/** TP/TTPa > 1,5 × controle = 2. */
export function scoreCoag(ratio: number): number {
  return ratio > 1.5 ? 2 : 0;
}

/** Bilirrubina total > 3,5 mg/dL = 6 (no original, só em > 1 mês de vida). */
export function scoreBilirubin(v: number): number {
  return v > 3.5 ? 6 : 0;
}

/** Potássio: 6,5–7,5 = 1; < 3,0 ou > 7,5 = 5. 3,0–3,5 = 0 (como no Neoped). */
export function scorePotassium(v: number): number {
  if (v < 3.0 || v > 7.5) return 5;
  if (v >= 6.5) return 1;
  return 0;
}

/** Cálcio: 7,0–8,0 / 12,0–15,0 = 2; < 7,0 ou > 15,0 = 6. */
export function scoreCalcium(v: number): number {
  if (v < 7.0 || v > 15.0) return 6;
  if (v <= 8.0 || v >= 12.0) return 2;
  return 0;
}

/** Glicose: 40–60 / 250–400 = 4; < 40 ou > 400 = 8. */
export function scoreGlucose(v: number): number {
  if (v < 40 || v > 400) return 8;
  if (v <= 60 || v >= 250) return 4;
  return 0;
}

/** Bicarbonato < 16 ou > 32 = 3. */
export function scoreBicarbonate(v: number): number {
  return v < 16 || v > 32 ? 3 : 0;
}

// ---------------------------------------------------------------------------
// Probabilidade de óbito (fórmula do Neoped)
// ---------------------------------------------------------------------------

export const MORTALITY = { intercept: -5.4, coefficient: 0.16 };

export function mortalityProbability(score: number): number {
  const logit = MORTALITY.intercept + MORTALITY.coefficient * score;
  return 1 / (1 + Math.exp(-logit));
}

function fmtPct(p: number): string {
  const pct = p * 100;
  return `${pct.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

export function calculatePrism(input: PrismInput): PrismResult {
  const age = scoreAge(input.ageGroup);
  const b: PrismBreakdownItem[] = [];

  const push = (key: string, label: string, value: string, points: number) => {
    b.push({ key, label, value, points, altered: points > 0 });
  };

  // ---- Sinais vitais
  if (input.sbp !== undefined) push("sbp", "PA sistólica", fmt(input.sbp, "mmHg"), scoreSbp(input.sbp, age));
  if (input.dbp !== undefined) push("dbp", "PA diastólica", fmt(input.dbp, "mmHg"), scoreDbp(input.dbp));
  if (input.hr !== undefined) push("hr", "Frequência cardíaca", fmt(input.hr, "bpm"), scoreHr(input.hr, age));
  if (input.rr !== undefined)
    push("rr", "Frequência respiratória", input.rr === 0 ? "Apneia" : fmt(input.rr, "irpm"), scoreRr(input.rr, age));

  // ---- Respiratório
  if (input.pfRatio !== undefined) push("pfRatio", "PaO₂/FiO₂", fmt(input.pfRatio, "mmHg", 0), scorePf(input.pfRatio));
  if (input.paco2 !== undefined) push("paco2", "PaCO₂", fmt(input.paco2, "mmHg"), scorePaco2(input.paco2));

  // ---- Laboratório
  if (input.coagRatio !== undefined)
    push("coagRatio", "TP/TTPa (razão)", fmt(input.coagRatio, "× controle"), scoreCoag(input.coagRatio));
  if (input.bilirubin !== undefined)
    push("bilirubin", "Bilirrubina total", fmt(input.bilirubin, "mg/dL", 1), scoreBilirubin(input.bilirubin));
  if (input.potassium !== undefined)
    push("potassium", "Potássio", fmt(input.potassium, "mEq/L", 1), scorePotassium(input.potassium));
  if (input.calcium !== undefined)
    push("calcium", "Cálcio", fmt(input.calcium, "mg/dL", 1), scoreCalcium(input.calcium));
  if (input.glucose !== undefined) push("glucose", "Glicose", fmt(input.glucose, "mg/dL"), scoreGlucose(input.glucose));
  if (input.bicarbonate !== undefined)
    push("bicarbonate", "Bicarbonato", fmt(input.bicarbonate, "mEq/L", 1), scoreBicarbonate(input.bicarbonate));

  // ---- Neurológico
  if (input.glasgow !== undefined) push("glasgow", "Glasgow", fmt(input.glasgow), scoreGlasgow(input.glasgow));
  if (input.pupils) push("pupils", "Reação pupilar", PUPIL_LABELS[input.pupils], scorePupils(input.pupils));

  const total = b.reduce((s, x) => s + x.points, 0);
  const p = mortalityProbability(total);
  const risk = classifyRisk(p);

  return {
    modelVersion: MODEL_VERSION,
    total,
    breakdown: b,
    risk,
    mortalityProbability: p,
    mortalityEstimate: fmtPct(p),
    interpretation: interpretationFor(risk),
    informedVariables: b.length,
  };
}

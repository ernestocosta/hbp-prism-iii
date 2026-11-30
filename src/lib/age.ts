import type { AgeGroup } from "./prism3";

/**
 * Faixa etária a partir da idade na admissão (vinda do MV).
 * lactente 1–< 12 meses · criança 12 meses–12 anos (≤ 144 meses) · adolescente > 144 meses.
 * Abaixo de 1 mês retorna null: a UTI Pediátrica só recebe a partir de 1 mês e as
 * faixas neonatais não aparecem na tela (o tipo AgeGroup mantém os valores neo_* para
 * avaliações antigas do histórico).
 */
export function ageGroupFromAge(days: number | null, months: number | null): AgeGroup | null {
  if (days === null || months === null || days < 0) return null;
  if (months < 1) return null;
  if (months < 12) return "infant";
  if (months <= 144) return "child";
  return "adolescent";
}

/** "3 anos e 2 meses", "5 meses", "10 dias". */
export function describeAge(days: number | null, months: number | null): string {
  if (days === null || months === null || days < 0) return "";
  const m = Math.floor(months);
  if (m < 1) return `${days} ${days === 1 ? "dia" : "dias"}`;
  const years = Math.floor(m / 12);
  const rest = m % 12;
  if (years === 0) return `${rest} ${rest === 1 ? "mês" : "meses"}`;
  const y = `${years} ${years === 1 ? "ano" : "anos"}`;
  return rest ? `${y} e ${rest} ${rest === 1 ? "mês" : "meses"}` : y;
}

/** "2026-10-22T08:30" → "22/10/2026 08:30" (ou só "08:30" com timeOnly). */
export function formatLocal(value: string | null | undefined, timeOnly = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value ?? "");
  if (!m) return "";
  const time = m[4] ? `${m[4]}:${m[5]}` : "";
  if (timeOnly) return time;
  return `${m[3]}/${m[2]}/${m[1]}${time ? ` ${time}` : ""}`;
}

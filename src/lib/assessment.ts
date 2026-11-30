import type { PrismInput, PrismResult } from "./prism3";
import type { SessionUser } from "./session";

/**
 * Avaliação PRISM III salva (tabela `assessments` no PostgreSQL).
 * `createdAt` é ISO 8601 (UTC); a formatação pt-BR é feita só na exibição.
 */
export interface Assessment {
  id: string;
  /** Número do atendimento (CD_ATENDIMENTO do Soul MV). */
  patientId?: string;
  createdAt: string;
  createdBy: SessionUser | null;
  input: PrismInput;
  result: PrismResult;
  observations: string;
}

/** Formata a data de criação; aceita ISO e o formato legado pt-BR em texto. */
export function formatCreatedAt(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString("pt-BR");
}

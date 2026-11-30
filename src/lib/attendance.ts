/**
 * Lê o código de atendimento (CD_ATENDIMENTO) de várias fontes, em ordem:
 *
 * 1. Query string da própria app (nomes abaixo, sem diferenciar maiúsculas/minúsculas)
 * 2. Path da URL — ex.: /2771299 (quando o MV substitui a variável no path)
 * 3. window.name — alguns embeddings de iframe usam esse canal
 * 4. document.referrer — URL do módulo MV que originou a navegação
 *
 * Só aceita valores numéricos; placeholders não substituídos pelo MV
 * (ex.: "CDATENDIMENTO", "{CD_ATENDIMENTO}") são descartados.
 * Retorna null quando nenhuma fonte tem o código (modo standalone).
 */
const KEYS = [
  "CD_ATENDIMENTO",
  "PAR_CD_ATENDIMENTO",
  "CDATENDIMENTO",
  "NR_ATENDIMENTO",
  "ATENDIMENTO",
  "hospital-admission",
];
const KEYS_UPPER = KEYS.map((k) => k.toUpperCase());

function valid(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = v.trim();
  return /^\d{1,12}$/.test(t) ? t : null;
}

function fromParams(params: URLSearchParams): string | null {
  // Respeita a ordem de prioridade de KEYS, ignorando maiúsculas/minúsculas.
  const found = new Map<string, string>();
  params.forEach((value, key) => {
    const k = key.toUpperCase();
    if (KEYS_UPPER.includes(k) && !found.has(k)) found.set(k, value);
  });
  for (const k of KEYS_UPPER) {
    const v = valid(found.get(k));
    if (v) return v;
  }
  return null;
}

export function getAttendanceCode(): string | null {
  const direct = fromParams(new URLSearchParams(window.location.search));
  if (direct) return direct;

  const pathSegment = valid(window.location.pathname.replace(/^\//, "").split("/")[0]);
  if (pathSegment) return pathSegment;

  if (window.name) {
    try {
      const named = fromParams(new URLSearchParams(window.name));
      if (named) return named;
    } catch {
      // não é query string
    }
    const plain = valid(window.name);
    if (plain) return plain;
  }

  if (document.referrer) {
    try {
      const fromRef = fromParams(new URL(document.referrer).searchParams);
      if (fromRef) return fromRef;
    } catch {
      // referrer inválido
    }
  }

  return null;
}

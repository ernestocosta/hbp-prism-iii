/**
 * Usuário de sessão — profissional que abriu a calculadora pelo PEP (Soul MV).
 *
 * O PEP abre a calculadora passando o profissional logado na URL. Lemos pelos
 * mesmos canais do CD_ATENDIMENTO (ver attendance.ts), em ordem:
 *
 * 1. Query string da própria app
 * 2. window.name (embeddings em iframe)
 * 3. document.referrer (URL do módulo MV que originou a navegação)
 *
 * Parâmetros aceitos (o primeiro preenchido vence):
 *   código:   CD_USUARIO, CDUSUARIO, PAR_CD_USUARIO, CD_PRESTADOR, PAR_CD_PRESTADOR
 *   nome:     NM_USUARIO, NMUSUARIO, PAR_NM_USUARIO, NM_PRESTADOR, PAR_NM_PRESTADOR
 *   conselho: DS_CONSELHO, NR_CONSELHO, PAR_NR_CONSELHO (ex.: "CRM-PA 12345")
 *
 * Placeholders não substituídos pelo MV ("{NM_USUARIO}", "NMUSUARIO"...) são
 * descartados. O usuário identificado fica no sessionStorage da aba, para
 * sobreviver a um F5. Sem nenhum parâmetro (modo standalone) retorna null e o
 * histórico registra "Usuário não identificado".
 */
export interface SessionUser {
  id: string;
  name: string;
  /** Login / código do usuário no MV. */
  username: string;
  role?: string;
  /** Conselho profissional (CRM, COREN...), quando enviado pelo PEP. */
  council?: string;
}

const ID_KEYS = ["CD_USUARIO", "CDUSUARIO", "PAR_CD_USUARIO", "CD_PRESTADOR", "PAR_CD_PRESTADOR"];
const NAME_KEYS = ["NM_USUARIO", "NMUSUARIO", "PAR_NM_USUARIO", "NM_PRESTADOR", "PAR_NM_PRESTADOR"];
const COUNCIL_KEYS = ["DS_CONSELHO", "NR_CONSELHO", "PAR_NR_CONSELHO"];
const ALL_KEYS = [...ID_KEYS, ...NAME_KEYS, ...COUNCIL_KEYS];
const STORAGE_KEY = "prism3:session-user";

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, "");
const PLACEHOLDERS = new Set(ALL_KEYS.map(norm));

function clean(v: string | null | undefined, max: number): string | null {
  if (!v) return null;
  const t = v.trim().replace(/\s+/g, " ");
  if (!t) return null;
  // Variável que o MV não substituiu: "{NM_USUARIO}", "%7BNM_USUARIO%7D", "NMUSUARIO"...
  if (/[{}]|%7B|%7D/i.test(t) || PLACEHOLDERS.has(norm(t))) return null;
  return t.slice(0, max);
}

function pick(params: URLSearchParams, keys: string[], max: number): string | null {
  for (const k of keys) {
    const v = clean(params.get(k), max);
    if (v) return v;
  }
  return null;
}

function sources(): URLSearchParams[] {
  const list: URLSearchParams[] = [new URLSearchParams(window.location.search)];
  if (window.name && window.name.includes("=")) {
    try {
      list.push(new URLSearchParams(window.name));
    } catch {
      // window.name não é query string
    }
  }
  if (document.referrer) {
    try {
      list.push(new URL(document.referrer).searchParams);
    } catch {
      // referrer inválido
    }
  }
  return list;
}

function readStored(): SessionUser | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const u = JSON.parse(raw) as Partial<SessionUser>;
    return typeof u?.name === "string" && u.name ? (u as SessionUser) : null;
  } catch {
    return null;
  }
}

function store(user: SessionUser) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  } catch {
    // storage bloqueado — segue só em memória
  }
}

export function getCurrentUser(): SessionUser | null {
  for (const params of sources()) {
    const id = pick(params, ID_KEYS, 64);
    const name = pick(params, NAME_KEYS, 200);
    if (!id && !name) continue;
    const council = pick(params, COUNCIL_KEYS, 64);
    const user: SessionUser = {
      id: id ?? name!,
      name: name ?? `Usuário ${id}`,
      username: id ?? "",
      ...(council ? { council } : {}),
    };
    store(user);
    return user;
  }
  return readStored();
}

export interface AuditMeta {
  createdAt: string;
  createdBy: SessionUser | null;
  updatedAt?: string;
  updatedBy?: SessionUser | null;
}

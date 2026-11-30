/**
 * Integração somente leitura com o Soul MV (Oracle) — dados para o escore PRISM.
 *
 * DE-IDENTIFICADO: a rota devolve só o que o escore usa (idade, janela de
 * admissão na UTIP, sinais vitais da admissão e exames das primeiras 24 h). NÃO
 * devolve nome, prontuário, data de nascimento, leito ou convênio — o médico já vê
 * a identificação no cabeçalho do PEP. Identificação completa só depois da
 * validação do token do Link Seguro (NEXT_STEPS item 5).
 *
 * Variáveis de ambiente (arquivo /opt/prism3/oracle.env no servidor, fora do Git):
 *   MV_ORACLE_USER        usuário somente leitura
 *   MV_ORACLE_PASSWORD    senha
 *   MV_ORACLE_CONNECT     host:porta/servico
 *   MV_UTIP_UNIDADES      códigos de UNID_INT da UTI Pediátrica (padrão: 45 = UTI - A3)
 *   MV_LAB_HORAS_ANTES    horas antes da entrada na UTIP que ainda valem para exames (padrão: 2)
 *
 * Sem as credenciais a rota responde 503 e a tela segue no modo manual.
 * Toda consulta fica registrada em mv_access_log (PostgreSQL) e há limite por IP.
 */
const oracledb = require("oracledb");

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX = 60;
const hits = new Map();

/** Janela de coleta do PRISM (Neoped): primeiras 24 h de UTI. */
const WINDOW_HOURS = 24;

/** Até quantas horas antes/depois da janela os exames são listados como "fora da janela" (só aviso). */
const LAB_AVISO_HORAS = 72;

/** Códigos de SINAL_VITAL do HBP e faixas plausíveis (fora disso = erro de digitação, descartado). */
const SV = {
  fc: { codes: [2], min: 20, max: 300 },
  fr: { codes: [3], min: 0, max: 150 },
  pas: { codes: [4], min: 20, max: 250 },
  pad: { codes: [5], min: 10, max: 200 },
};

function utipUnits() {
  const list = String(process.env.MV_UTIP_UNIDADES || "45")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^\d{1,6}$/.test(s));
  return list.length ? list.join(", ") : "45";
}

/** Horas antes da entrada na UTIP aceitas para exames (exame colhido na chegada, ainda no PS/setor de origem). */
function labHorasAntes() {
  const n = Number(process.env.MV_LAB_HORAS_ANTES ?? 2);
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 12) : 2;
}

let pool = null;
let poolPromise = null;

function configured() {
  return Boolean(process.env.MV_ORACLE_USER && process.env.MV_ORACLE_PASSWORD && process.env.MV_ORACLE_CONNECT);
}

function getPool() {
  if (pool) return Promise.resolve(pool);
  if (!poolPromise) {
    poolPromise = oracledb
      .createPool({
        user: process.env.MV_ORACLE_USER,
        password: process.env.MV_ORACLE_PASSWORD,
        connectString: process.env.MV_ORACLE_CONNECT,
        poolMin: 0,
        poolMax: 4,
        poolIncrement: 1,
        poolTimeout: 60,
        queueTimeout: 10000,
      })
      .then((p) => {
        pool = p;
        return p;
      })
      .catch((err) => {
        poolPromise = null;
        throw err;
      });
  }
  return poolPromise;
}

async function query(sql, binds) {
  const p = await getPool();
  const conn = await p.getConnection();
  try {
    conn.callTimeout = 15000;
    const r = await conn.execute(sql, binds);
    return r.rows || [];
  } finally {
    await conn.close();
  }
}

/**
 * Entrada atual na UTIP: última movimentação I (internação) ou O (troca de leito)
 * para um leito da UTIP vindo de FORA da UTIP (troca de leito interna não conta).
 * Sem movimentação, a janela usa a abertura do atendimento (aproximada).
 * CD_PACIENTE é usado só internamente (exames de outros atendimentos do mesmo
 * paciente, ex.: PS) e nunca sai na resposta.
 */
function sqlEntrada(units) {
  return `
    SELECT a.cd_atendimento,
           a.cd_paciente,
           TO_CHAR(NVL(a.hr_atendimento, a.dt_atendimento), 'YYYY-MM-DD"T"HH24:MI') AS abertura,
           TO_CHAR(e.inicio, 'YYYY-MM-DD"T"HH24:MI') AS entrada,
           e.tp_mov,
           e.veio_de,
           NVL(e.qtd_admissoes, 0) AS qtd_admissoes,
           TRUNC(NVL(e.inicio, NVL(a.hr_atendimento, a.dt_atendimento)) - p.dt_nascimento) AS idade_dias,
           MONTHS_BETWEEN(NVL(e.inicio, NVL(a.hr_atendimento, a.dt_atendimento)), p.dt_nascimento) AS idade_meses
      FROM dbamv.atendime a
      JOIN dbamv.paciente p ON p.cd_paciente = a.cd_paciente
      LEFT JOIN (
        SELECT x.cd_atendimento, x.inicio, x.tp_mov, x.veio_de, x.qtd_admissoes
          FROM (
            SELECT m.cd_atendimento,
                   NVL(m.hr_mov_int, m.dt_mov_int) AS inicio,
                   m.tp_mov,
                   ua.ds_unid_int AS veio_de,
                   COUNT(*) OVER () AS qtd_admissoes,
                   ROW_NUMBER() OVER (ORDER BY NVL(m.hr_mov_int, m.dt_mov_int) DESC) AS rn
              FROM dbamv.mov_int m
              JOIN dbamv.leito l ON l.cd_leito = m.cd_leito
              LEFT JOIN dbamv.leito la ON la.cd_leito = m.cd_leito_anterior
              LEFT JOIN dbamv.unid_int ua ON ua.cd_unid_int = la.cd_unid_int
             WHERE m.cd_atendimento = :cd
               AND l.cd_unid_int IN (${units})
               AND m.tp_mov IN ('I', 'O')
               AND NVL(la.cd_unid_int, -1) NOT IN (${units})
          ) x
         WHERE x.rn = 1
      ) e ON e.cd_atendimento = a.cd_atendimento
     WHERE a.cd_atendimento = :cd`;
}

const inRange = (k) =>
  `(i.cd_sinal_vital IN (${SV[k].codes.join(",")}) AND i.valor BETWEEN ${SV[k].min} AND ${SV[k].max})`;
const outRange = (k) =>
  `(i.cd_sinal_vital IN (${SV[k].codes.join(",")}) AND i.valor NOT BETWEEN ${SV[k].min} AND ${SV[k].max})`;
const ALL_CODES = Object.values(SV).flatMap((s) => s.codes);
const SV_KEYS = Object.keys(SV);

/** Janela dos sinais vitais: da entrada na UTIP até 24 h depois. Usa DATA_COLETA (hora real da aferição). */
const SV_JANELA = `
       AND c.data_coleta BETWEEN TO_DATE(:ini, 'YYYY-MM-DD"T"HH24:MI')
                             AND TO_DATE(:ini, 'YYYY-MM-DD"T"HH24:MI') + ${WINDOW_HOURS}/24`;

/**
 * PRIMEIRA aferição de cada sinal vital a partir da entrada na UTIP
 * (avaliação da admissão, pedida pela equipe médica da UTIP).
 * Cada sinal é pego no primeiro registro válido dele: se a 1ª coleta não tiver
 * PA, por exemplo, a PA vem da coleta seguinte (a tela mostra o horário).
 */
const SQL_SINAIS_PRIMEIRA = `
    SELECT x.cd_sinal_vital, x.valor, TO_CHAR(x.data_coleta, 'YYYY-MM-DD"T"HH24:MI') AS coleta
      FROM (
        SELECT i.cd_sinal_vital, i.valor, c.data_coleta,
               ROW_NUMBER() OVER (PARTITION BY i.cd_sinal_vital
                                  ORDER BY c.data_coleta, c.cd_coleta_sinal_vital) AS rn
          FROM dbamv.coleta_sinal_vital c
          JOIN dbamv.itcoleta_sinal_vital i ON i.cd_coleta_sinal_vital = c.cd_coleta_sinal_vital
         WHERE c.cd_atendimento = :cd
           AND (${SV_KEYS.map(inRange).join(" OR ")})
           AND NVL(i.sn_ativo, 'S') = 'S'
           AND i.valor IS NOT NULL${SV_JANELA}
      ) x
     WHERE x.rn = 1`;

/** Quantidade de aferições na janela, primeira/última e valores descartados (fora da faixa plausível). */
const SQL_SINAIS_RESUMO = `
    SELECT SUM(CASE WHEN ${SV_KEYS.map(outRange).join(" OR ")} THEN 1 ELSE 0 END) AS descartados,
           COUNT(DISTINCT c.cd_coleta_sinal_vital) AS coletas,
           TO_CHAR(MIN(c.data_coleta), 'YYYY-MM-DD"T"HH24:MI') AS primeira,
           TO_CHAR(MAX(c.data_coleta), 'YYYY-MM-DD"T"HH24:MI') AS ultima
      FROM dbamv.coleta_sinal_vital c
      JOIN dbamv.itcoleta_sinal_vital i ON i.cd_coleta_sinal_vital = c.cd_coleta_sinal_vital
     WHERE c.cd_atendimento = :cd
       AND i.cd_sinal_vital IN (${ALL_CODES.join(",")})
       AND NVL(i.sn_ativo, 'S') = 'S'
       AND i.valor IS NOT NULL${SV_JANELA}`;

/** Nome do exame em maiúsculas e sem acento (POTÁSSIO → POTASSIO, CÁLCIO → CALCIO). */
const NM_EXAME = `UPPER(TRANSLATE(e.nm_exa_lab, 'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ', 'aaaaeeiooouc' || 'AAAAEEIOOOUC'))`;
const EXAMES_RE = "GASOMETRIA|POTASSIO|CALCIO TOTAL|BILIRRUBINA|^GLICOSE";

/** Todos os atendimentos do paciente (o exame pode ter sido pedido no PS, antes da internação). */
const ATENDIMENTOS_PACIENTE = `(SELECT a2.cd_atendimento FROM dbamv.atendime a2 WHERE a2.cd_paciente = :pac)`;

/**
 * Resultados de laboratório do paciente entre :ini_aviso e :fim_aviso (hora da coleta do pedido).
 * A janela larga serve só para avisar na tela quando há exame fora das 24 h; a
 * separação entre "na janela" e "fora" é feita no Node.
 * RES_EXA guarda um campo por linha (NM_CAMPO / DS_RESULTADO), ligado ao item do pedido.
 */
const SQL_EXAMES = `
    SELECT e.nm_exa_lab,
           r.nm_campo,
           r.ds_resultado,
           p.cd_atendimento AS cd_at,
           TO_CHAR(NVL(p.hr_coleta, p.hr_ped_lab), 'YYYY-MM-DD"T"HH24:MI') AS coleta
      FROM dbamv.ped_lab p
      JOIN dbamv.itped_lab i ON i.cd_ped_lab = p.cd_ped_lab
      JOIN dbamv.res_exa r ON r.cd_ped_lab = i.cd_ped_lab AND r.cd_exa_lab = i.cd_exa_lab
      JOIN dbamv.exa_lab e ON e.cd_exa_lab = i.cd_exa_lab
     WHERE p.cd_atendimento IN ${ATENDIMENTOS_PACIENTE}
       AND r.ds_resultado IS NOT NULL
       AND REGEXP_LIKE(${NM_EXAME}, '${EXAMES_RE}')
       AND NVL(p.hr_coleta, p.hr_ped_lab) BETWEEN TO_DATE(:ini_aviso, 'YYYY-MM-DD"T"HH24:MI')
                                              AND TO_DATE(:fim_aviso, 'YYYY-MM-DD"T"HH24:MI')`;

/** Exames do escore pedidos na janela e ainda sem resultado liberado. */
const SQL_EXAMES_PENDENTES = `
    SELECT COUNT(*) AS n
      FROM dbamv.ped_lab p
      JOIN dbamv.itped_lab i ON i.cd_ped_lab = p.cd_ped_lab
      JOIN dbamv.exa_lab e ON e.cd_exa_lab = i.cd_exa_lab
     WHERE p.cd_atendimento IN ${ATENDIMENTOS_PACIENTE}
       AND REGEXP_LIKE(${NM_EXAME}, '${EXAMES_RE}')
       AND NVL(p.hr_coleta, p.hr_ped_lab) BETWEEN TO_DATE(:ini_lab, 'YYYY-MM-DD"T"HH24:MI')
                                              AND TO_DATE(:fim, 'YYYY-MM-DD"T"HH24:MI')
       AND NOT EXISTS (
             SELECT 1 FROM dbamv.res_exa r
              WHERE r.cd_ped_lab = i.cd_ped_lab
                AND r.cd_exa_lab = i.cd_exa_lab
                AND r.ds_resultado IS NOT NULL)`;

/** Glicemia capilar (sinais vitais 19 = GLICEMIA, 9 = DEXTRO) na janela dos exames. */
const SQL_GLICEMIA_CAPILAR = `
    SELECT i.valor, c.cd_atendimento AS cd_at, TO_CHAR(c.data_coleta, 'YYYY-MM-DD"T"HH24:MI') AS coleta
      FROM dbamv.coleta_sinal_vital c
      JOIN dbamv.itcoleta_sinal_vital i ON i.cd_coleta_sinal_vital = c.cd_coleta_sinal_vital
     WHERE c.cd_atendimento IN ${ATENDIMENTOS_PACIENTE}
       AND i.cd_sinal_vital IN (19, 9)
       AND NVL(i.sn_ativo, 'S') = 'S'
       AND i.valor IS NOT NULL
       AND c.data_coleta BETWEEN TO_DATE(:ini_lab, 'YYYY-MM-DD"T"HH24:MI')
                             AND TO_DATE(:fim, 'YYYY-MM-DD"T"HH24:MI')`;

/** Faixas plausíveis dos exames (fora disso = erro de digitação, descartado). */
const LAB_RANGE = {
  potassio: [1, 12],
  calcio: [2, 20],
  bilirrubina: [0, 60],
  glicose: [10, 1500],
  paco2: [5, 200],
  pao2: [10, 700],
  bicarbonato: [2, 60],
};

/** Maiúsculas, sem acento e sem espaços nas pontas. */
const norm = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();

/** Qual variável do escore cada campo de resultado alimenta (ou null). */
function classificaExame(exame, campo) {
  const e = norm(exame);
  const f = norm(campo);
  if (/GASOMETRIA/.test(e)) {
    const arterial = /ARTERIAL/.test(e);
    if (/^P\.?A?CO2\b/.test(f)) return arterial ? "paco2" : null;
    if (/^P\.?A?O2\b/.test(f)) return arterial ? "pao2" : null;
    if (/HCO3|BICARB/.test(f)) return "bicarbonato";
    if (/^K\b|^K\+|POTASS/.test(f)) return "potassio";
    if (/GLIC/.test(f)) return "glicose";
    return null;
  }
  if (/^POTASSIO \(SANGUE/.test(e)) return "potassio";
  if (/^CALCIO TOTAL \(SANGUE/.test(e)) return "calcio";
  if (/BILIRRUBINA/.test(e)) {
    if (/BILIRRUBINA TOTAL/.test(f)) return "bilirrubina";
    if (/^RESULTADO$/.test(f) && /BILIRRUBINA TOTAL/.test(e) && !/FRA/.test(e)) return "bilirrubina";
    return null;
  }
  if (/^GLICOSE( - \d+.{0,2} AMOSTRA)?$/.test(e)) return "glicose";
  return null;
}

/** "4,7" / "4.7" / "131.90 mmHg" → número; texto sem número ou com "<"/">" → null. */
function numResultado(v) {
  const t = String(v ?? "").trim();
  if (!t || /[<>]/.test(t)) return null;
  const m = /-?\d+(?:[.,]\d+)?/.exec(t);
  if (!m) return null;
  const n = Number(m[0].replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/**
 * Agrupa valores por variável: menor, maior, quantidade e horários.
 * Só entram os exames da janela [iniLab, fim]; os de fora viram aviso (foraJanela).
 */
function resumoExames(rows, capilar, { cd, inicio, iniLab, fim }) {
  const acc = {};
  let descartados = 0;
  const fora = { n: 0, primeira: null, ultima: null, variaveis: [] };
  const add = (k, v, coleta, fonte, cdAt) => {
    if (v === null) return;
    const [lo, hi] = LAB_RANGE[k];
    if (v < lo || v > hi) {
      descartados++;
      return;
    }
    if (!coleta || coleta < iniLab || coleta > fim) {
      fora.n++;
      if (coleta && (!fora.primeira || coleta < fora.primeira)) fora.primeira = coleta;
      if (coleta && (!fora.ultima || coleta > fora.ultima)) fora.ultima = coleta;
      if (!fora.variaveis.includes(k)) fora.variaveis.push(k);
      return;
    }
    const a = (acc[k] = acc[k] || {
      min: v,
      max: v,
      n: 0,
      primeira: coleta,
      ultima: coleta,
      fontes: [],
      antesDaEntrada: false,
      outroAtendimento: false,
    });
    a.min = Math.min(a.min, v);
    a.max = Math.max(a.max, v);
    a.n++;
    if (coleta < a.primeira) a.primeira = coleta;
    if (coleta > a.ultima) a.ultima = coleta;
    if (!a.fontes.includes(fonte)) a.fontes.push(fonte);
    if (coleta < inicio) a.antesDaEntrada = true;
    if (cdAt !== null && String(cdAt) !== String(cd)) a.outroAtendimento = true;
  };
  for (const r of rows) {
    const k = classificaExame(r.NM_EXA_LAB, r.NM_CAMPO);
    if (k)
      add(
        k,
        numResultado(r.DS_RESULTADO),
        r.COLETA || null,
        /GASOMETRIA/i.test(r.NM_EXA_LAB) ? "gasometria" : "laboratório",
        num(r.CD_AT),
      );
  }
  for (const r of capilar) add("glicose", num(r.VALOR), r.COLETA || null, "glicemia capilar", num(r.CD_AT));
  return { ...acc, descartados, foraJanela: fora.n ? fora : null };
}

function addHours(isoLocal, h) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(isoLocal || "");
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) + h * 3600000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

const num = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

function clientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  return fwd || req.socket.remoteAddress || "";
}

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > RATE_MAX;
}

/**
 * Atendimento aberto no PEP pelo computador que chamou a API.
 * O MVPEP_LINK_SEGURO não passa nada para a calculadora (testado: URL, window.name,
 * postMessage), mas o PEP grava em REGISTRO_AUDITORIA um acesso (ACE) ao
 * "Prontuário do Paciente" com o IP da máquina a cada prontuário aberto.
 * A tabela tem centenas de milhões de linhas: olha só as últimas 30 mil pela PK
 * (~1 h de movimento) e, dentro delas, o acesso mais recente do IP na janela.
 */
const SQL_PEP_ATUAL = `
    SELECT cd_atendimento, em
      FROM (
        SELECT /*+ INDEX_DESC(ra CNT_REGISTRO_AUDITORIA_PK) */
               ra.cd_atendimento,
               TO_CHAR(ra.tz_registro_auditoria, 'HH24:MI') AS em
          FROM dbamv.registro_auditoria ra
         WHERE ra.cd_registro_auditoria > (SELECT MAX(x.cd_registro_auditoria) - 30000
                                             FROM dbamv.registro_auditoria x)
           AND ra.tp_registro_auditoria = 'ACE'
           AND ra.ds_modulo_auditoria LIKE 'Prontu%rio do Paciente'
           AND ra.nm_maquina_registro_auditoria = :ip
           AND ra.cd_atendimento IS NOT NULL
           AND ra.tz_registro_auditoria > SYSTIMESTAMP - NUMTODSINTERVAL(:min, 'MINUTE')
         ORDER BY ra.cd_registro_auditoria DESC
      )
     WHERE ROWNUM = 1`;

/** Minutos para trás que valem como "prontuário aberto agora" (MV_PEP_JANELA_MIN, padrão 30). */
function pepJanelaMin() {
  const n = Number(process.env.MV_PEP_JANELA_MIN || 30);
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 1), 240) : 30;
}

/** Código de SINAL_VITAL → chave (fc, fr, pas, pad). */
function svKey(code) {
  const c = num(code);
  return SV_KEYS.find((k) => SV[k].codes.includes(c)) || null;
}

function register(app, { pg, fail }) {
  let auditReady = null;
  const audit = async (ip, cd, status) => {
    try {
      if (!auditReady) {
        auditReady = pg.query(`
          CREATE TABLE IF NOT EXISTS mv_access_log (
            id BIGSERIAL PRIMARY KEY,
            accessed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            ip TEXT,
            cd_atendimento TEXT,
            status INTEGER
          )`);
      }
      await auditReady;
      await pg.query("INSERT INTO mv_access_log (ip, cd_atendimento, status) VALUES ($1, $2, $3)", [ip, cd, status]);
    } catch (err) {
      auditReady = null;
      console.error("Falha ao gravar mv_access_log", err.message);
    }
  };

  app.get("/api/mv/status", async (_req, res) => {
    if (!configured()) return res.json({ configured: false, ok: false });
    try {
      await query("SELECT 1 AS ok FROM dual", {});
      res.json({ configured: true, ok: true });
    } catch (err) {
      console.error("MV indisponível", err.message);
      res.json({ configured: true, ok: false, error: String(err.message).split("\n")[0] });
    }
  });

  /** Atendimento do último prontuário aberto no PEP por este computador (ver SQL_PEP_ATUAL). */
  app.get("/api/mv/atendimento-atual", async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!configured()) return fail(res, 503, "Integração com o MV não configurada.");

    const ip = clientIp(req).replace(/^::ffff:/, "");
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return res.json({ atendimento: null });
    if (rateLimited(ip)) return fail(res, 429, "Muitas consultas ao MV. Aguarde alguns minutos.");

    try {
      const [r] = await query(SQL_PEP_ATUAL, { ip, min: pepJanelaMin() });
      audit(ip, r ? String(r.CD_ATENDIMENTO) : null, r ? 200 : 204);
      if (!r) return res.json({ atendimento: null });
      res.json({ atendimento: String(r.CD_ATENDIMENTO), em: r.EM || null });
    } catch (err) {
      console.error("Falha ao buscar o atendimento aberto no PEP", err.message);
      res.json({ atendimento: null });
    }
  });

  // GET /api/mv/prism/:cd — dados de-identificados para pré-preencher o escore
  app.get("/api/mv/prism/:cd", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const cd = String(req.params.cd || "");
    if (!/^\d{1,12}$/.test(cd)) return fail(res, 400, "Número de atendimento inválido.");
    if (!configured()) return fail(res, 503, "Integração com o MV não configurada.");

    const ip = clientIp(req);
    if (rateLimited(ip)) {
      audit(ip, cd, 429);
      return fail(res, 429, "Muitas consultas ao MV. Aguarde alguns minutos.");
    }

    try {
      const [e] = await query(sqlEntrada(utipUnits()), { cd: Number(cd) });
      if (!e) {
        audit(ip, cd, 404);
        return fail(res, 404, "Atendimento não encontrado no MV.");
      }

      const encontrada = Boolean(e.ENTRADA);
      const inicio = e.ENTRADA || e.ABERTURA;
      const fim = addHours(inicio, WINDOW_HOURS);

      // Sinais vitais: primeira aferição de cada sinal a partir da entrada na UTIP.
      let sinais = null;
      if (inicio) {
        const binds = { cd: Number(cd), ini: inicio };
        const [primeiras, [s]] = await Promise.all([
          query(SQL_SINAIS_PRIMEIRA, binds),
          query(SQL_SINAIS_RESUMO, binds),
        ]);
        sinais = {
          pas: null,
          pad: null,
          fc: null,
          fr: null,
          descartados: num(s?.DESCARTADOS) || 0,
          coletas: num(s?.COLETAS) || 0,
          primeira: s?.PRIMEIRA || null,
          ultima: s?.ULTIMA || null,
        };
        for (const r of primeiras) {
          const k = svKey(r.CD_SINAL_VITAL);
          if (k && !sinais[k]) sinais[k] = { valor: num(r.VALOR), coleta: r.COLETA || null };
        }
      }

      // Exames: falha aqui não derruba o preenchimento dos sinais vitais.
      let exames = null;
      const horasAntes = labHorasAntes();
      if (inicio && e.CD_PACIENTE !== null && e.CD_PACIENTE !== undefined) {
        const iniLab = addHours(inicio, -horasAntes);
        try {
          const pac = Number(e.CD_PACIENTE);
          const [rows, capilar] = await Promise.all([
            query(SQL_EXAMES, {
              pac,
              ini_aviso: addHours(inicio, -LAB_AVISO_HORAS),
              fim_aviso: addHours(inicio, WINDOW_HOURS + LAB_AVISO_HORAS),
            }),
            query(SQL_GLICEMIA_CAPILAR, { pac, ini_lab: iniLab, fim }),
          ]);
          exames = resumoExames(rows, capilar, { cd, inicio, iniLab, fim });
          try {
            const [p] = await query(SQL_EXAMES_PENDENTES, { pac, ini_lab: iniLab, fim });
            exames.pendentes = num(p?.N) || 0;
          } catch (err) {
            console.error("Falha ao consultar exames pendentes no MV", err.message);
          }
        } catch (err) {
          console.error("Falha ao consultar exames no MV", err.message);
        }
      }

      audit(ip, cd, 200);
      res.json({
        atendimento: String(e.CD_ATENDIMENTO),
        idadeDias: num(e.IDADE_DIAS),
        idadeMeses: num(e.IDADE_MESES),
        janela: { inicio, fim, aproximada: !encontrada },
        janelaExames: inicio ? { inicio: addHours(inicio, -horasAntes), fim, horasAntes } : null,
        entradaUtip: encontrada
          ? {
              tipo: e.TP_MOV,
              veioDe: e.VEIO_DE || null,
              readmissao: num(e.QTD_ADMISSOES) > 1,
            }
          : null,
        sinais,
        exames,
      });
    } catch (err) {
      audit(ip, cd, 502);
      fail(res, 502, "Erro ao consultar o MV.", err);
    }
  });

  // Rotas de diagnóstico (fase 2): descobrir no MV o que dá para preencher automaticamente.
  // Desligar com MV_DIAG=0 no oracle.env depois de concluída a investigação.
  if (process.env.MV_DIAG !== "0") {
    require("./mv-diag").register(app, {
      query,
      configured,
      rateLimited,
      clientIp,
      audit,
      fail,
      sqlEntrada,
      utipUnits,
      windowHours: WINDOW_HOURS,
    });
  }
}

module.exports = { register };

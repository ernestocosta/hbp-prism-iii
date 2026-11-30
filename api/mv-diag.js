/**
 * Rotas de DIAGNÓSTICO do Soul MV (fase 2 do pré-preenchimento).
 *
 * Objetivo: descobrir, sem rodar SQL à mão, onde ficam no MV os dados que o
 * escore usa além dos sinais vitais (gasometria, bioquímica, coagulograma,
 * Glasgow, pupilas, FiO₂).
 *
 *   GET /api/mv/diag/catalogo          catálogos (sinais vitais, tabelas e exames do laboratório)
 *   GET /api/mv/diag/atendimento/:cd   o que existe para um atendimento nas 24 h após a entrada na UTIP
 *   POST/GET /api/mv/diag/origem       como o PEP abriu a calculadora (URL, referrer, window.name, postMessage)
 *
 * Somente leitura, consultas fixas (nada vem do usuário além do nº do atendimento),
 * mesmo limite por IP e mesma auditoria (mv_access_log) da rota principal.
 * Colunas de identificação do paciente são removidas da resposta.
 * Desligar com MV_DIAG=0 em /opt/prism3/oracle.env ao final da investigação.
 */
const oracledb = require("oracledb");

oracledb.fetchAsString = [oracledb.CLOB];

/** Colunas que nunca saem na resposta (identificação do paciente). */
const PII =
  /PACIENTE|NASC|CPF|^RG$|_RG$|MAE|PAI$|ENDERECO|TELEFONE|CELULAR|EMAIL|NM_SOCIAL|CNS|PRONTUARIO|NM_RESPONSAVEL/i;

/** Nomes de tabela que podem guardar pedido/resultado de laboratório. */
const LAB_TABLES = "PED_LAB|EXA_LAB|LAB_|_LAB|RES_EXA|RESULT|LAUDO|GASOM";

/** Exames que interessam ao escore. */
const LAB_EXAMS =
  /GASOM|POTASS|C[AÁ]LCIO|GLIC|BILIRR|PROTROMB|\bTP\b|TTPA|TROMBOPL|COAGUL|BICARB|HCO3|PCO2|PO2|FIO2|LACTATO|IONOGRAMA|ELETR[OÓ]LITO/i;

/** Sinais vitais que interessam ao escore. */
const SV_HINTS = /GLASGOW|PUPIL|FIO2|FI O2|SAT|SPO2|O2|GLICEM|DEXTRO|HGT|PA |PRESS|FREQ|TEMP/i;

const SAFE_NAME = /^[A-Z0-9_$#]{1,30}$/;

function scrub(rows) {
  return rows.map((r) => {
    const o = {};
    for (const [k, v] of Object.entries(r)) if (!PII.test(k)) o[k] = v;
    return o;
  });
}

function rowMatches(row, re) {
  return Object.values(row).some((v) => typeof v === "string" && re.test(v));
}

function register(app, { query, configured, rateLimited, clientIp, audit, fail, sqlEntrada, utipUnits, windowHours }) {
  /** Executa um passo e guarda o erro (tabela/coluna inexistente, sem permissão) sem derrubar os outros. */
  async function step(out, name, fn) {
    try {
      out[name] = await fn();
    } catch (err) {
      out.erros = out.erros || {};
      out.erros[name] = String(err.message || err).split("\n")[0];
    }
  }

  function guard(req, res, cd) {
    res.set("Cache-Control", "no-store");
    if (!configured()) {
      fail(res, 503, "Integração com o MV não configurada.");
      return null;
    }
    const ip = clientIp(req);
    if (rateLimited(ip)) {
      audit(ip, cd, 429);
      fail(res, 429, "Muitas consultas ao MV. Aguarde alguns minutos.");
      return null;
    }
    return ip;
  }

  /** Tabelas do laboratório visíveis para o usuário do MV e as colunas de cada uma. */
  async function labTables() {
    const tables = await query(
      `SELECT table_name FROM all_tables
        WHERE owner = 'DBAMV' AND REGEXP_LIKE(table_name, :re)
        ORDER BY table_name`,
      { re: LAB_TABLES },
    );
    const names = tables
      .map((t) => t.TABLE_NAME)
      .filter((n) => SAFE_NAME.test(n))
      .slice(0, 200);
    let cols = [];
    if (names.length) {
      cols = await query(
        `SELECT table_name, column_name, data_type FROM all_tab_columns
          WHERE owner = 'DBAMV' AND REGEXP_LIKE(table_name, :re)
          ORDER BY table_name, column_id`,
        { re: LAB_TABLES },
      );
    }
    const byTable = {};
    for (const c of cols) {
      if (!names.includes(c.TABLE_NAME)) continue;
      (byTable[c.TABLE_NAME] = byTable[c.TABLE_NAME] || []).push(`${c.COLUMN_NAME}:${c.DATA_TYPE}`);
    }
    return { names, byTable };
  }

  // GET /api/mv/diag/catalogo
  app.get("/api/mv/diag/catalogo", async (req, res) => {
    const ip = guard(req, res, "diag-catalogo");
    if (!ip) return;
    const out = {};

    await step(out, "sinaisVitais", async () => {
      const rows = await query("SELECT * FROM dbamv.sinal_vital WHERE ROWNUM <= 1000", {});
      return { total: rows.length, relevantes: rows.filter((r) => rowMatches(r, SV_HINTS)), todos: rows };
    });

    await step(out, "tabelasLaboratorio", async () => labTables());

    await step(out, "examesLaboratorio", async () => {
      const rows = await query("SELECT * FROM dbamv.exa_lab WHERE ROWNUM <= 20000", {});
      return { total: rows.length, relevantes: rows.filter((r) => rowMatches(r, LAB_EXAMS)).slice(0, 500) };
    });

    audit(ip, "diag-catalogo", 200);
    res.json(out);
  });

  // GET /api/mv/diag/atendimento/:cd
  app.get("/api/mv/diag/atendimento/:cd", async (req, res) => {
    const cd = String(req.params.cd || "");
    if (!/^\d{1,12}$/.test(cd)) return fail(res, 400, "Número de atendimento inválido.");
    const ip = guard(req, res, cd);
    if (!ip) return;
    const n = Number(cd);
    const out = { atendimento: cd, janelaHoras: windowHours };

    let inicio = null;
    await step(out, "entrada", async () => {
      const [e] = await query(sqlEntrada(utipUnits()), { cd: n });
      if (!e) return null;
      inicio = e.ENTRADA || e.ABERTURA;
      return { inicio, entradaUtip: Boolean(e.ENTRADA), veioDe: e.VEIO_DE || null };
    });
    if (!out.entrada) {
      audit(ip, cd, 404);
      return fail(res, 404, "Atendimento não encontrado no MV.");
    }

    // Todos os sinais vitais registrados na janela (código, descrição, quantidade, menor/maior valor)
    await step(out, "sinaisVitais", async () => {
      const sql = (withDesc) => `
        SELECT i.cd_sinal_vital${withDesc ? ", MAX(s.ds_sinal_vital) AS ds_sinal_vital" : ""},
               COUNT(*) AS qtd, MIN(i.valor) AS menor, MAX(i.valor) AS maior,
               TO_CHAR(MIN(c.data_coleta), 'YYYY-MM-DD"T"HH24:MI') AS primeira,
               TO_CHAR(MAX(c.data_coleta), 'YYYY-MM-DD"T"HH24:MI') AS ultima
          FROM dbamv.coleta_sinal_vital c
          JOIN dbamv.itcoleta_sinal_vital i ON i.cd_coleta_sinal_vital = c.cd_coleta_sinal_vital
          ${withDesc ? "LEFT JOIN dbamv.sinal_vital s ON s.cd_sinal_vital = i.cd_sinal_vital" : ""}
         WHERE c.cd_atendimento = :cd
           AND NVL(i.sn_ativo, 'S') = 'S'
           AND c.data_coleta BETWEEN TO_DATE(:ini, 'YYYY-MM-DD"T"HH24:MI')
                                 AND TO_DATE(:ini, 'YYYY-MM-DD"T"HH24:MI') + ${windowHours}/24
         GROUP BY i.cd_sinal_vital
         ORDER BY i.cd_sinal_vital`;
      try {
        return await query(sql(true), { cd: n, ini: inicio });
      } catch {
        return await query(sql(false), { cd: n, ini: inicio });
      }
    });

    // Pedidos e itens de laboratório do atendimento (atendimento inteiro, para ver a estrutura)
    await step(out, "pedidosLaboratorio", async () =>
      scrub(await query("SELECT * FROM dbamv.ped_lab WHERE cd_atendimento = :cd AND ROWNUM <= 100", { cd: n })),
    );
    await step(out, "itensLaboratorio", async () =>
      scrub(
        await query(
          `SELECT i.*, e.nm_exa_lab AS nm_exame_diag
             FROM dbamv.itped_lab i
             LEFT JOIN dbamv.exa_lab e ON e.cd_exa_lab = i.cd_exa_lab
            WHERE i.cd_ped_lab IN (SELECT cd_ped_lab FROM dbamv.ped_lab WHERE cd_atendimento = :cd)
              AND ROWNUM <= 500`,
          { cd: n },
        ),
      ),
    );

    // Tabelas de resultado: qualquer tabela do laboratório ligada ao pedido (CD_PED_LAB / CD_ITPED_LAB)
    await step(out, "resultados", async () => {
      const { byTable } = await labTables();
      const result = {};
      const candidates = Object.entries(byTable)
        .filter(([t, cols]) => !["PED_LAB", "ITPED_LAB"].includes(t) && cols.some((c) => /^CD_(IT)?PED_LAB:/.test(c)))
        .slice(0, 15);
      for (const [t, cols] of candidates) {
        const key = cols.some((c) => c.startsWith("CD_PED_LAB:")) ? "CD_PED_LAB" : "CD_ITPED_LAB";
        const sub =
          key === "CD_PED_LAB"
            ? "SELECT cd_ped_lab FROM dbamv.ped_lab WHERE cd_atendimento = :cd"
            : `SELECT i.cd_itped_lab FROM dbamv.itped_lab i
                 JOIN dbamv.ped_lab p ON p.cd_ped_lab = i.cd_ped_lab
                WHERE p.cd_atendimento = :cd`;
        try {
          const rows = await query(`SELECT * FROM dbamv.${t} WHERE ${key} IN (${sub}) AND ROWNUM <= 300`, { cd: n });
          if (rows.length) result[t] = scrub(rows);
        } catch (err) {
          result[t] = { erro: String(err.message || err).split("\n")[0] };
        }
      }
      return result;
    });

    audit(ip, cd, 200);
    res.json(out);
  });

  // ---- Origem da abertura pelo PEP ----------------------------------------
  // A tela, quando não acha o nº do atendimento, manda aqui como foi aberta
  // (URL, referrer, window.name, origens dos frames-pai). Fica só em memória
  // (últimas 50 aberturas/mensagens, some ao reiniciar a API) para descobrir o que o
  // módulo MVPEP_LINK_SEGURO passa para a calculadora.
  const origens = [];
  const cut = (v, n) => (typeof v === "string" ? v.slice(0, n) : null);

  app.post("/api/mv/diag/origem", (req, res) => {
    const b = req.body || {};
    origens.unshift({
      em: new Date().toISOString(),
      ip: clientIp(req),
      href: cut(b.href, 2000),
      referrer: cut(b.referrer, 2000),
      windowName: cut(b.windowName, 2000),
      ancestorOrigins: Array.isArray(b.ancestorOrigins) ? b.ancestorOrigins.slice(0, 5).map((o) => cut(o, 200)) : [],
      emIframe: Boolean(b.emIframe),
      tipo: cut(b.tipo, 20) || "abertura",
      mensagemOrigem: cut(b.mensagemOrigem, 200),
      mensagem: cut(b.mensagem, 4000),
      headerReferer: cut(req.headers.referer, 2000),
      userAgent: cut(req.headers["user-agent"], 300),
    });
    origens.length = Math.min(origens.length, 50);
    res.status(204).end();
  });

  app.get("/api/mv/diag/origem", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(origens);
  });
}

module.exports = { register };

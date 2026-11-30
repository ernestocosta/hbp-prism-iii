const express = require("express");
const { Pool } = require("pg");

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "100kb" }));

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const ID_RE = /^[0-9a-f-]{8,64}$/i;
const PATIENT_RE = /^\d{1,12}$/;

async function initDb() {
  for (let i = 10; i > 0; i--) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS assessments (
          id TEXT PRIMARY KEY,
          patient_id TEXT,
          created_at TEXT NOT NULL,
          created_by JSONB,
          input JSONB NOT NULL,
          result JSONB NOT NULL,
          observations TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS idx_patient ON assessments(patient_id);
        -- v2: data real de gravação (ordenação correta) e exclusão lógica
        ALTER TABLE assessments ADD COLUMN IF NOT EXISTS recorded_at TIMESTAMPTZ NOT NULL DEFAULT now();
        ALTER TABLE assessments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
      `);
      console.log("Banco inicializado.");
      return;
    } catch (err) {
      console.log(`Aguardando banco... (${i - 1} tentativas restantes)`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  console.error("Falha ao conectar ao banco.");
  process.exit(1);
}

/**
 * Normaliza o profissional enviado pelo front (vem do PEP). Aceita só campos
 * conhecidos e com tamanho limitado; sem nome válido grava null.
 */
function sanitizeUser(u) {
  if (!u || typeof u !== "object") return null;
  const s = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const name = s(u.name, 200);
  if (!name) return null;
  const user = { id: s(u.id, 64) ?? name, name, username: s(u.username, 64) ?? "" };
  const council = s(u.council, 64);
  if (council) user.council = council;
  const role = s(u.role, 64);
  if (role) user.role = role;
  return user;
}

function fail(res, status, message, err) {
  if (err) console.error(message, err);
  res.status(status).json({ error: message });
}

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch (err) {
    fail(res, 503, "Banco indisponível", err);
  }
});

// GET /api/assessments?patientId=2771299
app.get("/api/assessments", async (req, res) => {
  const patientId = String(req.query.patientId ?? "").trim();
  if (!PATIENT_RE.test(patientId)) {
    return fail(res, 400, "Informe um número de atendimento válido.");
  }
  try {
    const { rows } = await pool.query(
      `SELECT * FROM assessments
        WHERE patient_id = $1 AND deleted_at IS NULL
        ORDER BY recorded_at DESC
        LIMIT 100`,
      [patientId],
    );
    res.json(
      rows.map((r) => ({
        id: r.id,
        patientId: r.patient_id,
        createdAt: r.created_at,
        createdBy: r.created_by,
        input: r.input,
        result: r.result,
        observations: r.observations,
      })),
    );
  } catch (err) {
    fail(res, 500, "Erro ao consultar avaliações.", err);
  }
});

// POST /api/assessments
app.post("/api/assessments", async (req, res) => {
  const a = req.body ?? {};
  if (typeof a.id !== "string" || !ID_RE.test(a.id)) return fail(res, 400, "ID inválido.");
  if (typeof a.patientId !== "string" || !PATIENT_RE.test(a.patientId))
    return fail(res, 400, "Número de atendimento obrigatório e numérico.");
  if (!a.input || typeof a.input !== "object" || !a.result || typeof a.result !== "object")
    return fail(res, 400, "Avaliação incompleta.");
  if (typeof a.result.total !== "number") return fail(res, 400, "Resultado inválido.");
  const observations = typeof a.observations === "string" ? a.observations.slice(0, 4000) : "";
  const createdAt =
    typeof a.createdAt === "string" && !Number.isNaN(Date.parse(a.createdAt))
      ? a.createdAt
      : new Date().toISOString();

  try {
    await pool.query(
      `INSERT INTO assessments (id, patient_id, created_at, created_by, input, result, observations)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [
        a.id,
        a.patientId,
        createdAt,
        JSON.stringify(sanitizeUser(a.createdBy)),
        JSON.stringify(a.input),
        JSON.stringify(a.result),
        observations,
      ],
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    fail(res, 500, "Erro ao salvar avaliação.", err);
  }
});

// DELETE /api/assessments/:id — exclusão lógica (mantém o registro para auditoria)
app.delete("/api/assessments/:id", async (req, res) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return fail(res, 400, "ID inválido.");
  try {
    const { rowCount } = await pool.query(
      "UPDATE assessments SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL",
      [id],
    );
    if (rowCount === 0) return fail(res, 404, "Avaliação não encontrada.");
    res.json({ ok: true });
  } catch (err) {
    fail(res, 500, "Erro ao excluir avaliação.", err);
  }
});

// Integração somente leitura com o Soul MV (desligada sem /opt/prism3/oracle.env).
require("./mv").register(app, { pg: pool, fail });

initDb().then(() => {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`API rodando na porta ${PORT}`));
});

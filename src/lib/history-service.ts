import type { Assessment } from "./assessment";

const API = "/api/assessments";

async function ensureOk(res: Response): Promise<Response> {
  if (!res.ok) {
    let msg = `Erro ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) msg = body.error;
    } catch {
      // resposta sem JSON
    }
    throw new Error(msg);
  }
  return res;
}

export const historyService = {
  /** Lista as avaliações de um atendimento (mais recentes primeiro). */
  async list(patientId: string): Promise<Assessment[]> {
    const res = await fetch(`${API}?patientId=${encodeURIComponent(patientId)}`);
    await ensureOk(res);
    return res.json();
  },

  async save(entry: Assessment): Promise<void> {
    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
    });
    await ensureOk(res);
  },

  /** Exclusão lógica de uma avaliação (o registro continua no banco para auditoria). */
  async remove(id: string): Promise<void> {
    const res = await fetch(`${API}/${encodeURIComponent(id)}`, { method: "DELETE" });
    await ensureOk(res);
  },
};

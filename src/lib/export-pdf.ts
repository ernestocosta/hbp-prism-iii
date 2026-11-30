import { AGE_GROUP_LABELS, PRISM_VARIABLE_COUNT, RISK_LABELS, type PrismInput, type PrismResult } from "./prism3";

const RISK_COLORS = {
  low: "#16a34a",
  moderate: "#ca8a04",
  high: "#dc2626",
  very_high: "#7f1d1d",
} as const;

/** Escapa texto livre antes de inserir no HTML do relatório. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface ReportData {
  patientId: string;
  responsible: string;
  calculatedAt: string;
  input: PrismInput;
  result: PrismResult;
  observations: string;
  developerLogoUrl: string;
}

export function openPdfReport(d: ReportData): boolean {
  const w = window.open("", "_blank");
  if (!w) return false;
  const { result: r, input } = d;
  const rows = r.breakdown
    .map(
      (b) =>
        `<tr><td>${escapeHtml(b.label)}</td><td>${escapeHtml(b.value)}</td><td style="text-align:right">${
          b.altered ? `+${b.points}` : "0"
        }</td></tr>`,
    )
    .join("");

  w.document.write(`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Avaliação PRISM III${
    d.patientId ? ` — Atend. ${escapeHtml(d.patientId)}` : ""
  }</title>
<style>
body{font-family:system-ui,sans-serif;padding:32px;color:#0f172a;max-width:800px;margin:auto}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:8px}
.logo{width:40px;height:40px;border-radius:8px;background:#2b3a6b;color:#fff;display:grid;place-items:center;font-weight:800;font-size:14px}
h1{margin:0;font-size:18px}
.sub{color:#475569;font-size:12px;margin-bottom:16px}
.atend{display:inline-block;margin-left:10px;padding:2px 8px;border-radius:4px;background:#f1f5f9;font-size:12px;font-weight:600;color:#2b3a6b}
.score{font-size:44px;font-weight:800;color:#2b3a6b;line-height:1}
.risk{display:inline-block;padding:3px 10px;border-radius:999px;color:#fff;font-weight:600;font-size:12px}
table{width:100%;border-collapse:collapse;margin-top:8px}
td,th{padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:12px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}
.box{border:1px solid #e2e8f0;border-radius:8px;padding:12px}
.label{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#64748b;margin-bottom:4px}
.meta td{border:none;padding:2px 8px 2px 0}
.foot{margin-top:28px;padding-top:10px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:center;font-size:10px;color:#64748b}
.foot img{height:26px}
</style></head><body>
<div class="brand">
  <div class="logo">BP</div>
  <div>
    <h1>Avaliação PRISM III${d.patientId ? `<span class="atend">Atend. ${escapeHtml(d.patientId)}</span>` : ""}</h1>
    <div class="sub">Hospital Beneficente Portuguesa do Pará — UTI Pediátrica</div>
  </div>
</div>
<div class="sub">Calculado em ${escapeHtml(d.calculatedAt)} — Responsável: ${escapeHtml(d.responsible)}</div>
<table class="meta">
  <tr><td><b>Faixa etária:</b> ${AGE_GROUP_LABELS[input.ageGroup]}</td><td><b>Período:</b> sinais vitais da admissão; demais variáveis: valores mais críticos nas primeiras 24 h de UTI</td></tr>
</table>
<div class="grid">
  <div class="box"><div class="label">Escore PRISM III</div><div class="score">${r.total}</div>
  <div style="font-size:11px;color:#64748b;margin-top:4px">de 76 pontos possíveis</div></div>
  <div class="box">
    <div class="label">Probabilidade estimada de óbito</div>
    <div class="score" style="font-size:30px">${r.mortalityEstimate}</div>
    <span class="risk" style="background:${RISK_COLORS[r.risk]}">${RISK_LABELS[r.risk]}</span>
  </div>
</div>
<p style="font-size:12px;margin-top:12px">${escapeHtml(r.interpretation)}</p>
<h3 style="font-size:13px;margin-top:16px">Contribuição por variável (${r.informedVariables} de ${PRISM_VARIABLE_COUNT} informadas; não informadas = normais)</h3>
<table><thead><tr><th align="left">Variável</th><th align="left">Valor</th><th align="right">Pontos</th></tr></thead>
<tbody>${rows || '<tr><td colspan="3">Nenhuma variável informada</td></tr>'}</tbody></table>
${
  d.observations
    ? `<h3 style="font-size:13px;margin-top:16px">Observações</h3><p style="font-size:12px;white-space:pre-wrap">${escapeHtml(d.observations)}</p>`
    : ""
}
<p style="font-size:10px;color:#64748b;margin-top:16px">Ferramenta de apoio à decisão clínica — não substitui o julgamento da equipe assistencial.
Probabilidade: logit = −5,40 + 0,16 × escore (calculadora Neoped). Ref.: Pollack MM et al. Crit Care Med 1988;16:1110-1116.</p>
<div class="foot"><span>Gerado em ${new Date().toLocaleString("pt-BR")}</span>
<span style="display:flex;align-items:center;gap:6px">Desenvolvido por <img src="${d.developerLogoUrl}" alt="Control Desk"></span></div>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>
</body></html>`);
  w.document.close();
  return true;
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardList, Save, Stethoscope } from "lucide-react";
import { toast } from "sonner";

import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TooltipProvider } from "@/components/ui/tooltip";

import { BpLogo } from "@/components/prism/BpLogo";
import { Field, NumField, isOutOfRange, parseNum } from "@/components/prism/FormFields";
import { AgeGroupSelector } from "@/components/prism/AgeGroupSelector";
import { ResultCard } from "@/components/prism/ResultCard";
import { AssessmentHistory } from "@/components/prism/AssessmentHistory";
import { RiskLegend } from "@/components/prism/RiskLegend";
import { MoreInfo } from "@/components/prism/MoreInfo";
import { DevelopedBy, controlDeskLogo } from "@/components/prism/DevelopedBy";
import { MvSummary } from "@/components/prism/MvSummary";

import {
  SCORE_AGE_LABELS,
  MODEL_VERSION,
  PUPIL_LABELS,
  calculatePrism,
  scoreAge,
  scoreBicarbonate,
  scoreCalcium,
  scoreGlucose,
  scorePotassium,
  type AgeGroup,
  type PrismInput,
  type PrismResult,
  type PupilReaction,
} from "@/lib/prism3";
import { getCurrentUser } from "@/lib/session";
import { historyService } from "@/lib/history-service";
import { getAttendanceCode } from "@/lib/attendance";
import { openPdfReport } from "@/lib/export-pdf";
import { mvService, type MvExame, type MvExameKey, type MvPrismData, type MvSinal, type MvStatus } from "@/lib/mv-service";
import { ageGroupFromAge, describeAge, formatLocal } from "@/lib/age";
import type { Assessment } from "@/lib/assessment";

// ---------------------------------------------------------------------------
// Campos numéricos do formulário (ordem igual à calculadora Neoped)
// ---------------------------------------------------------------------------

type NumKey =
  | "sbp"
  | "dbp"
  | "hr"
  | "rr"
  | "pfRatio"
  | "paco2"
  | "coagRatio"
  | "bilirubin"
  | "potassium"
  | "calcium"
  | "glucose"
  | "bicarbonate"
  | "glasgow";

interface NumDef {
  key: NumKey;
  label: string;
  unit?: string;
  min: number;
  max: number;
  placeholder: string;
  tooltip?: string;
  integer?: boolean;
}

const SECTIONS: { title: string; fields: NumDef[] }[] = [
  {
    title: "Sinais vitais",
    fields: [
      {
        key: "sbp",
        label: "PA sistólica",
        unit: "mmHg",
        min: 0,
        max: 300,
        placeholder: "Ex: 90",
        tooltip:
          "< 1 ano: 130–160 ou 55–65 = 2; > 160 ou 40–54 = 6; < 40 = 7. ≥ 1 ano: 150–200 ou 65–75 = 2; > 200 ou 50–64 = 6; < 50 = 7.",
      },
      {
        key: "dbp",
        label: "PA diastólica",
        unit: "mmHg",
        min: 0,
        max: 250,
        placeholder: "Ex: 60",
        tooltip: "Pontua se > 110 mmHg (6 pontos).",
      },
      {
        key: "hr",
        label: "Frequência cardíaca",
        unit: "bpm",
        min: 0,
        max: 350,
        placeholder: "Ex: 120",
        tooltip: "< 1 ano: > 160 ou < 90 = 4. ≥ 1 ano: > 150 ou < 80 = 4.",
      },
      {
        key: "rr",
        label: "Frequência respiratória",
        unit: "irpm",
        min: 0,
        max: 200,
        placeholder: "Ex: 30",
        tooltip: "< 1 ano: 61–90 = 1; > 90 = 5. ≥ 1 ano: 51–70 = 1; > 70 = 5. Informe 0 para apneia (5 pontos).",
      },
    ],
  },
  {
    title: "Respiratório",
    fields: [
      {
        key: "pfRatio",
        label: "PaO₂/FiO₂",
        unit: "mmHg",
        min: 0,
        max: 700,
        placeholder: "Ex: 350",
        tooltip: "Relação PaO₂/FiO₂ (FiO₂ em fração, ex.: 0,4). 200–300 = 2; < 200 = 3.",
      },
      {
        key: "paco2",
        label: "PaCO₂",
        unit: "mmHg",
        min: 5,
        max: 200,
        placeholder: "Ex: 40",
        tooltip: "51–65 = 1; > 65 = 5.",
      },
    ],
  },
  {
    title: "Laboratório",
    fields: [
      {
        key: "coagRatio",
        label: "TP/TTPa (razão)",
        unit: "× ctrl",
        min: 0,
        max: 20,
        placeholder: "Ex: 1,1",
        tooltip: "Razão paciente/controle. Pontua se > 1,5 × o controle (2 pontos).",
      },
      {
        key: "bilirubin",
        label: "Bilirrubina total",
        unit: "mg/dL",
        min: 0,
        max: 60,
        placeholder: "Ex: 0,8",
        tooltip: "Pontua se > 3,5 mg/dL (6 pontos). No método original, apenas em maiores de 1 mês.",
      },
      {
        key: "potassium",
        label: "Potássio",
        unit: "mEq/L",
        min: 0,
        max: 15,
        placeholder: "Ex: 4,0",
        tooltip: "6,5–7,5 = 1; < 3,0 ou > 7,5 = 5.",
      },
      {
        key: "calcium",
        label: "Cálcio",
        unit: "mg/dL",
        min: 0,
        max: 25,
        placeholder: "Ex: 9,5",
        tooltip: "Cálcio total. 7,0–8,0 ou 12,0–15,0 = 2; < 7,0 ou > 15,0 = 6.",
      },
      {
        key: "glucose",
        label: "Glicose",
        unit: "mg/dL",
        min: 0,
        max: 3000,
        placeholder: "Ex: 100",
        tooltip: "40–60 ou 250–400 = 4; < 40 ou > 400 = 8.",
      },
      {
        key: "bicarbonate",
        label: "Bicarbonato",
        unit: "mEq/L",
        min: 0,
        max: 60,
        placeholder: "Ex: 22",
        tooltip: "< 16 ou > 32 = 3.",
      },
    ],
  },
];

const GLASGOW_DEF: NumDef = { key: "glasgow", label: "Glasgow", min: 3, max: 15, placeholder: "3 a 15", integer: true };

const ALL_NUM_DEFS: NumDef[] = [...SECTIONS.flatMap((s) => s.fields), GLASGOW_DEF];

type FormState = {
  ageGroup: AgeGroup | "";
  pupils: PupilReaction | "";
  observations: string;
} & Record<NumKey, string>;

type FormKey = keyof FormState;

const EMPTY: FormState = {
  ageGroup: "",
  pupils: "",
  observations: "",
  sbp: "",
  dbp: "",
  hr: "",
  rr: "",
  pfRatio: "",
  paco2: "",
  coagRatio: "",
  bilirubin: "",
  potassium: "",
  calcium: "",
  glucose: "",
  bicarbonate: "",
  glasgow: "",
};

const REQUIRED: { key: FormKey; label: string }[] = [
  { key: "ageGroup", label: "Faixa etária" },
  { key: "sbp", label: "PA sistólica" },
  { key: "hr", label: "Frequência cardíaca" },
  { key: "glasgow", label: "Glasgow" },
  { key: "pupils", label: "Reação pupilar" },
];

/**
 * UUID v4. `crypto.randomUUID` só existe em contexto seguro (HTTPS/localhost);
 * a app roda em HTTP, então geramos o UUID com `crypto.getRandomValues`,
 * que funciona em qualquer contexto.
 */
function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    try {
      return crypto.randomUUID();
    } catch {
      // contexto inseguro — segue para o fallback
    }
  }
  const b = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(b);
  } else {
    for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  }
  b[6] = (b[6] & 0x0f) | 0x40; // versão 4
  b[8] = (b[8] & 0x3f) | 0x80; // variante RFC 4122
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function inputToForm(input: PrismInput, observations: string): FormState {
  const f: FormState = { ...EMPTY, observations };
  f.ageGroup = input.ageGroup;
  f.pupils = input.pupils ?? "";
  for (const d of ALL_NUM_DEFS) {
    const v = input[d.key];
    f[d.key] = v === undefined ? "" : d.integer ? String(v) : String(v).replace(".", ",");
  }
  return f;
}

// ---------------------------------------------------------------------------
// Pré-preenchimento a partir do Soul MV
// ---------------------------------------------------------------------------

/** Valores sugeridos pelo MV e o texto de origem exibido em cada campo. */
interface MvFill {
  values: Partial<Record<FormKey, string>>;
  details: Partial<Record<FormKey, string>>;
}

const decimal = (n: number) => String(n).replace(".", ",");

/**
 * Entre o menor e o maior valor das 24 h, escolhe o que pontua mais (exames).
 * Empate: fica com `tieBreak`.
 */
function worstOf(
  min: number | null,
  max: number | null,
  score: (v: number) => number,
  tieBreak: "min" | "max",
): number | null {
  if (min === null) return max;
  if (max === null) return min;
  const sMin = score(min);
  const sMax = score(max);
  if (sMin > sMax) return min;
  if (sMax > sMin) return max;
  return tieBreak === "min" ? min : max;
}

function mvToFill(d: MvPrismData): MvFill {
  const values: MvFill["values"] = {};
  const details: MvFill["details"] = {};

  const age = ageGroupFromAge(d.idadeDias, d.idadeMeses);
  if (age) {
    values.ageGroup = age;
    details.ageGroup = `idade na admissão: ${describeAge(d.idadeDias, d.idadeMeses)}`;
  }

  // Sinais vitais: PRIMEIRA aferição após a entrada na UTIP (avaliação da admissão).
  const s = d.sinais;
  if (s && s.coletas > 0) {
    const aprox = d.janela.aproximada ? " · janela aproximada (sem entrada na UTIP registrada no MV)" : "";
    const put = (k: NumKey, sv: MvSinal | null, nome: string) => {
      if (!sv || sv.valor === null) return;
      values[k] = decimal(sv.valor);
      const hora = formatLocal(sv.coleta);
      details[k] =
        sv.coleta && s.primeira && sv.coleta !== s.primeira
          ? `primeiro registro de ${nome} após a entrada na UTIP (${hora}) — não constava na 1ª aferição (${formatLocal(
              s.primeira,
            )})${aprox}`
          : `primeira aferição após a entrada na UTIP (${hora})${aprox}`;
    };
    put("sbp", s.pas, "PA sistólica");
    put("dbp", s.pad, "PA diastólica");
    put("hr", s.fc, "FC");
    put("rr", s.fr, "FR");
  }

  // Exames (laboratório, gasometria arterial e glicemia capilar): pior valor nas 24 h
  const ex = d.exames;
  if (ex) {
    const putEx = (k: NumKey, key: MvExameKey, pick: (e: MvExame) => number) => {
      const e = ex[key];
      if (!e) return;
      const faixa =
        e.primeira && e.ultima && e.primeira !== e.ultima
          ? `${formatLocal(e.primeira)} – ${formatLocal(e.ultima)}`
          : formatLocal(e.primeira);
      const qtd = `${e.n} ${e.n === 1 ? "resultado" : "resultados"}`;
      const mm = e.min !== e.max ? ` · mín ${decimal(e.min)} / máx ${decimal(e.max)}` : "";
      const avisos = [
        e.antesDaEntrada ? "inclui coleta antes da entrada na UTIP" : "",
        e.outroAtendimento ? "inclui outro atendimento do paciente (ex.: PS)" : "",
      ]
        .filter(Boolean)
        .map((t) => ` · ${t}`)
        .join("");
      values[k] = decimal(pick(e));
      details[k] = `${e.n === 1 ? "resultado" : "pior valor"} de ${qtd} nas 24 h da admissão (${e.fontes.join(", ")}${
        faixa ? `, ${faixa}` : ""
      })${mm}${avisos}`;
    };
    const worst = (score: (v: number) => number, tie: "min" | "max") => (e: MvExame) =>
      worstOf(e.min, e.max, score, tie) ?? e.max;
    putEx("potassium", "potassio", worst(scorePotassium, "max"));
    putEx("calcium", "calcio", worst(scoreCalcium, "min"));
    putEx("glucose", "glicose", worst(scoreGlucose, "max"));
    putEx("bicarbonate", "bicarbonato", worst(scoreBicarbonate, "min"));
    putEx("bilirubin", "bilirrubina", (e) => e.max);
    putEx("paco2", "paco2", (e) => e.max);
  }

  return { values, details };
}

const SELECT_CLS = "h-8 text-sm";

export default function App() {
  const [user] = useState(() => getCurrentUser());
  const [autoCode, setAutoCode] = useState(() => getAttendanceCode());
  /** Hora (HH:mm) do acesso ao prontuário no PEP que originou a detecção pelo computador. */
  const [autoPepEm, setAutoPepEm] = useState<string | null>(null);
  const [patientId, setPatientId] = useState<string>(autoCode ?? "");
  const patientIdRef = useRef(patientId);
  patientIdRef.current = patientId;
  const pid = patientId.trim();
  const pidValid = /^\d{1,12}$/.test(pid);

  // Diagnóstico: sem nº do atendimento na abertura, registra como o PEP abriu a tela
  // (URL, referrer, window.name) para descobrir o que o módulo do MV está passando.
  useEffect(() => {
    if (autoCode) return;
    try {
      const ancestors = window.location.ancestorOrigins ? Array.from(window.location.ancestorOrigins) : [];
      let emIframe = false;
      try {
        emIframe = window.self !== window.top;
      } catch {
        emIframe = true;
      }
      fetch("/api/mv/diag/origem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          href: window.location.href,
          referrer: document.referrer,
          windowName: window.name,
          ancestorOrigins: ancestors,
          emIframe,
        }),
        keepalive: true,
      }).catch(() => undefined);
    } catch {
      // diagnóstico nunca atrapalha a tela
    }
  }, [autoCode]);

  // Sem nº na URL: pergunta à API qual prontuário este computador abriu por último no PEP
  // (auditoria do MV pelo IP). Só preenche se o campo ainda estiver vazio.
  useEffect(() => {
    if (autoCode) return;
    let ativo = true;
    mvService.getAtendimentoAtual().then((r) => {
      // não sobrescreve o que o usuário já digitou enquanto a consulta rodava
      if (!ativo || !r || patientIdRef.current) return;
      setPatientId(r.atendimento);
      setAutoCode(r.atendimento);
      setAutoPepEm(r.em);
    });
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [form, setForm] = useState<FormState>(EMPTY);
  const [result, setResult] = useState<PrismResult | null>(null);
  const [calculatedInput, setCalculatedInput] = useState<PrismInput | null>(null);
  const [calculatedAt, setCalculatedAt] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);

  const [history, setHistory] = useState<Assessment[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Campos preenchidos automaticamente pelo MV → texto de origem (selo "MV").
  const [autoFields, setAutoFields] = useState<Map<FormKey, string>>(() => new Map());
  const [mvData, setMvData] = useState<MvPrismData | null>(null);
  const [mvStatus, setMvStatus] = useState<MvStatus | "idle" | "loading">("idle");
  const [mvMessage, setMvMessage] = useState<string | undefined>();
  const autoRef = useRef(autoFields);
  autoRef.current = autoFields;
  const formRef = useRef(form);
  formRef.current = form;

  // Contadores de requisição: descartam respostas atrasadas de um número digitado antes.
  const historyReq = useRef(0);
  const mvReq = useRef(0);

  const loadHistory = useCallback(async (id: string) => {
    const seq = ++historyReq.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const list = await historyService.list(id);
      if (seq !== historyReq.current) return;
      setHistory(list);
    } catch (e) {
      if (seq !== historyReq.current) return;
      setHistory([]);
      setHistoryError(e instanceof Error ? e.message : "Erro ao carregar histórico.");
    } finally {
      if (seq === historyReq.current) setHistoryLoading(false);
    }
  }, []);

  /**
   * Aplica os valores do MV: preenche campos vazios ou que ainda estão com o
   * valor automático anterior; campos editados pelo médico não são tocados.
   * Campos automáticos que o MV não trouxe desta vez são limpos (evita
   * sobrar valor de outro atendimento).
   */
  const applyMv = useCallback((fill: MvFill | null) => {
    const prev = formRef.current;
    const prevAuto = autoRef.current;
    const values = fill?.values ?? {};
    const details = fill?.details ?? {};
    const next = { ...prev } as Record<FormKey, string>;
    const nextAuto = new Map<FormKey, string>();

    for (const k of prevAuto.keys()) {
      if (!(k in values)) next[k] = EMPTY[k];
    }
    for (const k of Object.keys(values) as FormKey[]) {
      const v = values[k];
      if (v === undefined) continue;
      if (prev[k] === EMPTY[k] || prevAuto.has(k)) {
        next[k] = v;
        nextAuto.set(k, details[k] ?? "");
      }
    }
    setForm(next as FormState);
    setAutoFields(nextAuto);
  }, []);

  // Histórico e dados do MV com debounce enquanto o número do atendimento é digitado.
  useEffect(() => {
    if (!pidValid) {
      historyReq.current++;
      mvReq.current++;
      setHistory([]);
      setHistoryLoading(false);
      setHistoryError(null);
      setMvData(null);
      setMvStatus("idle");
      if (autoRef.current.size > 0) applyMv(null);
      return;
    }
    const t = setTimeout(async () => {
      loadHistory(pid);
      const seq = ++mvReq.current;
      setMvStatus("loading");
      const r = await mvService.getPrismData(pid);
      if (seq !== mvReq.current) return;
      setMvData(r.data);
      setMvStatus(r.status);
      setMvMessage(r.message);
      applyMv(r.data ? mvToFill(r.data) : null);
    }, 600);
    return () => clearTimeout(t);
  }, [pid, pidValid, loadHistory, applyMv]);

  /** Alteração manual: grava o valor e tira o selo "MV" do campo. */
  const set = <K extends FormKey>(k: K, v: FormState[K]) => {
    setForm((p) => ({ ...p, [k]: v }));
    setAutoFields((s) => {
      if (!s.has(k)) return s;
      const n = new Map(s);
      n.delete(k);
      return n;
    });
  };

  const autoProps = (k: FormKey) =>
    autoFields.has(k) ? { source: "mv" as const, sourceDetail: autoFields.get(k) || undefined } : {};

  const missing = REQUIRED.filter(({ key }) => !String(form[key]).trim());
  const invalidFields = ALL_NUM_DEFS.filter((d) => isOutOfRange(form[d.key], d.min, d.max, d.integer));

  const input: PrismInput | null = useMemo(() => {
    if (!form.ageGroup) return null;
    const nums = Object.fromEntries(ALL_NUM_DEFS.map((d) => [d.key, parseNum(form[d.key], d.integer)])) as Record<
      NumKey,
      number | undefined
    >;
    return {
      ageGroup: form.ageGroup,
      pupils: form.pupils || undefined,
      ...nums,
    };
  }, [form]);

  const resultOutdated = result !== null && JSON.stringify(input) !== JSON.stringify(calculatedInput);
  const alteredKeys = new Set(result?.breakdown.filter((b) => b.altered).map((b) => b.key) ?? []);

  const handleCalculate = () => {
    if (missing.length > 0 || !input) {
      toast.error(`Preencha os campos obrigatórios: ${missing.map((m) => m.label).join(", ")}.`);
      return;
    }
    if (invalidFields.length > 0) {
      toast.error(`Corrija os valores fora do intervalo: ${invalidFields.map((f) => f.label).join(", ")}.`);
      return;
    }
    const r = calculatePrism(input);
    setResult(r);
    setCalculatedInput(input);
    setCalculatedAt(new Date().toLocaleString("pt-BR"));
    setSavedId(null);
    toast.success(`PRISM III ${r.total} ${r.total === 1 ? "ponto" : "pontos"} · Óbito estimado ${r.mortalityEstimate}`);
    setTimeout(() => document.getElementById("resultado")?.scrollIntoView({ behavior: "smooth" }), 100);
  };

  const onSave = async () => {
    if (!result || !calculatedInput) return;
    if (resultOutdated) {
      toast.error("Valores alterados. Recalcule antes de salvar.");
      return;
    }
    if (!pidValid) {
      toast.error("Informe o nº do atendimento (somente números) para salvar.");
      document.getElementById("patient-id")?.focus();
      return;
    }
    if (savedId) {
      toast.info("Esta avaliação já foi salva.");
      return;
    }
    const entry: Assessment = {
      id: newId(),
      patientId: pid,
      createdAt: new Date().toISOString(),
      createdBy: user,
      input: calculatedInput,
      result,
      observations: form.observations,
    };
    setSaving(true);
    try {
      await historyService.save(entry);
      setSavedId(entry.id);
      toast.success("Avaliação salva no histórico.");
      await loadHistory(pid);
    } catch (e) {
      toast.error(`Não foi possível salvar: ${e instanceof Error ? e.message : "erro desconhecido"}.`);
    } finally {
      setSaving(false);
    }
  };

  const onOpenEntry = (entry: Assessment) => {
    // Avaliações do modelo antigo têm outros campos: ficam só para consulta no histórico.
    if (entry.result?.modelVersion !== MODEL_VERSION) {
      toast.info("Avaliação do modelo antigo — disponível apenas para consulta no histórico.");
      return;
    }
    setForm(inputToForm(entry.input, entry.observations));
    setAutoFields(new Map());
    setResult(entry.result);
    setCalculatedInput(entry.input);
    setCalculatedAt(new Date(entry.createdAt).toLocaleString("pt-BR"));
    setSavedId(entry.id);
    toast.info("Avaliação carregada do histórico.");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const onRemoveEntry = async (entry: Assessment) => {
    if (
      !window.confirm(
        `Excluir a avaliação de ${new Date(entry.createdAt).toLocaleString("pt-BR")} (${entry.result.total} pts)?`,
      )
    )
      return;
    try {
      await historyService.remove(entry.id);
      toast.info("Avaliação excluída.");
      if (savedId === entry.id) setSavedId(null);
      await loadHistory(pid);
    } catch (e) {
      toast.error(`Não foi possível excluir: ${e instanceof Error ? e.message : "erro desconhecido"}.`);
    }
  };

  const onReset = () => {
    // Nova avaliação: limpa tudo e reaplica o que veio do MV para este atendimento.
    const fill = mvData ? mvToFill(mvData) : null;
    setForm({ ...EMPTY, ...(fill?.values ?? {}) } as FormState);
    setAutoFields(new Map(Object.entries(fill?.details ?? {}).map(([k, v]) => [k as FormKey, v ?? ""])));
    setResult(null);
    setCalculatedInput(null);
    setCalculatedAt("");
    setSavedId(null);
    toast.info("Nova avaliação iniciada.");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const onExportPdf = () => {
    if (!result || !calculatedInput) return;
    if (resultOutdated) {
      toast.error("Valores alterados. Recalcule antes de exportar.");
      return;
    }
    const ok = openPdfReport({
      patientId: pidValid ? pid : "",
      responsible: user ? [user.name, user.council].filter(Boolean).join(" — ") : "Usuário não identificado",
      calculatedAt,
      input: calculatedInput,
      result,
      observations: form.observations,
      developerLogoUrl: new URL(controlDeskLogo, window.location.href).href,
    });
    if (!ok) toast.error("O navegador bloqueou a janela do relatório. Libere pop-ups para este endereço.");
  };

  const renderNum = (d: NumDef) => (
    <NumField
      key={d.key}
      label={d.label}
      unit={d.unit}
      required={REQUIRED.some((r) => r.key === d.key)}
      value={form[d.key]}
      onChange={(v) => set(d.key, v)}
      placeholder={d.placeholder}
      min={d.min}
      max={d.max}
      integer={d.integer}
      tooltip={d.tooltip}
      altered={alteredKeys.has(d.key) && form[d.key].trim() !== ""}
      {...autoProps(d.key)}
    />
  );

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex min-h-screen flex-col bg-background">
        <header className="border-b border-primary/20 bg-primary text-primary-foreground shadow-sm print:hidden">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex items-center gap-3">
              <BpLogo className="h-11 w-auto shrink-0" />
              <div>
                <div className="flex items-center gap-1.5">
                  <Stethoscope className="h-3 w-3 opacity-75" />
                  <span className="text-[10px] font-semibold uppercase tracking-widest opacity-75">UTI Pediátrica</span>
                </div>
                <h1 className="text-sm font-bold leading-tight">Avaliação PRISM III</h1>
              </div>
            </div>
            {pidValid && (
              <div className="flex items-center gap-1.5 rounded-md border border-primary-foreground/20 bg-primary-foreground/10 px-2.5 py-1.5">
                <ClipboardList className="h-3.5 w-3.5 opacity-70" />
                <div className="text-right">
                  <div className="text-[9px] font-medium uppercase tracking-wide opacity-70">Atendimento</div>
                  <div className="text-sm font-bold tabular-nums">{pid}</div>
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
            {/* Coluna principal */}
            <div className="min-w-0 space-y-4">
              <div className="rounded-xl border border-border/70 bg-card shadow-sm">
                <div className="border-b border-border/60 px-6 py-4 text-center">
                  <h2 className="text-base font-bold text-primary">Escore PRISM III</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Sinais vitais: <strong>primeira aferição na admissão na UTI</strong>. Exames e demais variáveis:{" "}
<strong>valores mais críticos nas primeiras 24 horas</strong>.
                    Campos em branco = normal.
                  </p>
                </div>

                <div className="space-y-5 px-4 py-5 sm:px-6">
                  {/* Nº do atendimento */}
                  <div className="rounded-lg border border-primary/25 bg-primary/5 px-4 py-3">
                    <label
                      htmlFor="patient-id"
                      className="mb-1.5 flex flex-wrap items-center gap-2 text-xs font-semibold text-primary"
                    >
                      <ClipboardList className="h-3.5 w-3.5" />
                      Nº do atendimento (CD_ATENDIMENTO)
                      {autoCode && pid === autoCode && (
                        <span className="rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-700">
                          detectado automaticamente
                        </span>
                      )}
                    </label>
                    <input
                      id="patient-id"
                      type="text"
                      inputMode="numeric"
                      value={patientId}
                      onChange={(e) => setPatientId(e.target.value.replace(/\D/g, ""))}
                      placeholder="Ex: 2771299 — copie do cabeçalho do PEP"
                      className="w-full rounded border border-primary/30 bg-white px-3 py-1.5 font-mono text-sm text-primary placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                    {!pid && (
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        Necessário para salvar e ver o histórico. Informe o número visível no topo do PEP.
                      </p>
                    )}
                    {autoPepEm !== null && pid === autoCode && (
                      <p className="mt-1 text-[10px] text-amber-700">
                        Último prontuário aberto no PEP neste computador{autoPepEm ? ` (às ${autoPepEm})` : ""}. Confira
                        com o paciente do cabeçalho do PEP.
                      </p>
                    )}
                    <MvSummary status={mvStatus} data={mvData} message={mvMessage} />
                  </div>

                  {/* Faixa etária */}
                  <section className="space-y-3">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Faixa etária
                    </h3>
                    <Field
                      label="Faixa etária"
                      required
                      tooltip="Define os limites de PA sistólica, FC e FR: até 12 meses usa os limites de < 1 ano; a partir de 1 ano, os de ≥ 1 ano."
                      {...autoProps("ageGroup")}
                    >
                      <AgeGroupSelector value={form.ageGroup} onChange={(v) => set("ageGroup", v)} />
                    </Field>
                  </section>

                  {SECTIONS.map((section) => (
                    <section key={section.title} className="space-y-3">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {section.title}
                      </h3>
                      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">{section.fields.map(renderNum)}</div>
                    </section>
                  ))}

                  {/* Neurológico */}
                  <section className="space-y-3">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Neurológico
                    </h3>
                    <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                      {renderNum({
                        ...GLASGOW_DEF,
                        tooltip: "Pontua se < 8 (6 pontos). Não considerar rebaixamento por sedação/analgesia.",
                      })}
                      <Field
                        label="Reação pupilar"
                        required
                        tooltip="Anisocóricas ou dilatadas = 4; fixas e dilatadas = 10."
                      >
                        <Select value={form.pupils} onValueChange={(v) => set("pupils", v as PupilReaction)}>
                          <SelectTrigger
                            className={`${SELECT_CLS} ${alteredKeys.has("pupils") ? "border-warning/70 bg-warning/5" : ""}`}
                          >
                            <SelectValue placeholder="Selecione" />
                          </SelectTrigger>
                          <SelectContent>
                            {(Object.keys(PUPIL_LABELS) as PupilReaction[]).map((k) => (
                              <SelectItem key={k} value={k}>
                                {PUPIL_LABELS[k]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                    </div>
                  </section>

                  {form.ageGroup && (
                    <p className="text-[10px] text-muted-foreground">
                      Limites aplicados: <strong>{SCORE_AGE_LABELS[scoreAge(form.ageGroup)]}</strong>.
                    </p>
                  )}

                  <Field label="Observações clínicas">
                    <Textarea
                      rows={3}
                      maxLength={4000}
                      placeholder="Comorbidades, contexto da internação, considerações adicionais..."
                      value={form.observations}
                      onChange={(e) => set("observations", e.target.value)}
                      className="text-sm"
                    />
                  </Field>

                  {missing.length > 0 && (
                    <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning-foreground">
                      Obrigatórios pendentes:{" "}
                      <span className="font-semibold">{missing.map((m) => m.label).join(", ")}</span>
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={handleCalculate}
                    className="w-full rounded-lg bg-primary py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                  >
                    Calcular
                  </button>
                </div>
              </div>

              {resultOutdated && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
                  Valores alterados desde o último cálculo — <strong>clique em Calcular para atualizar.</strong>
                </div>
              )}

              <ResultCard
                id="resultado"
                result={result}
                calculatedAt={calculatedAt}
                observations={form.observations}
                onPrint={() => window.print()}
                onExportPdf={onExportPdf}
                onReset={onReset}
              />

              <button
                type="button"
                onClick={onSave}
                disabled={!result || resultOutdated || saving || !!savedId}
                className="w-full rounded-xl bg-green-600 py-3.5 text-sm font-bold text-white shadow-md transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-40 print:hidden"
              >
                <span className="flex items-center justify-center gap-2">
                  <Save className="h-4 w-4" />
                  {saving ? "Salvando…" : savedId ? "Avaliação salva" : "Salvar avaliação"}
                </span>
              </button>

              <MoreInfo />
            </div>

            {/* Lateral */}
            <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start print:hidden">
              <AssessmentHistory
                patientId={pidValid ? pid : ""}
                entries={history}
                loading={historyLoading}
                error={historyError}
                onOpen={onOpenEntry}
                onRemove={onRemoveEntry}
              />
              <RiskLegend />
            </aside>
          </div>
        </main>

        <footer className="border-t border-border/60 bg-card/60 px-4 py-3 print:hidden">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 text-[11px] text-muted-foreground sm:flex-row">
            <span>
              Hospital Beneficente Portuguesa do Pará — Avaliação PRISM III •{" "}
              <span className="italic">Ferramenta de apoio à decisão clínica</span>
            </span>
            <DevelopedBy />
          </div>
        </footer>
      </div>
    </TooltipProvider>
  );
}

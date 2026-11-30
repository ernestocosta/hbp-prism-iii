import { Info } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Origem de um valor preenchido automaticamente. */
export type FieldSource = "mv";

/** Selo "MV" ao lado do rótulo dos campos preenchidos a partir do Soul MV. */
export function SourceBadge({ source, detail }: { source?: FieldSource; detail?: string }) {
  if (!source) return null;
  return (
    <span
      className="rounded bg-sky-100 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-sky-700"
      title={detail ? `Preenchido automaticamente do Soul MV — ${detail}` : "Preenchido automaticamente do Soul MV"}
    >
      MV
    </span>
  );
}

export function Field({
  label,
  required,
  tooltip,
  source,
  sourceDetail,
  children,
}: {
  label: string;
  required?: boolean;
  tooltip?: string;
  /** Valor preenchido automaticamente (mostra o selo). Some quando o usuário altera o campo. */
  source?: FieldSource;
  sourceDetail?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5">
        <Label className="text-xs font-medium text-foreground">
          {label} {required && <span className="text-destructive">*</span>}
        </Label>
        {tooltip && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground"
                aria-label={`Mais informações sobre ${label}`}
              >
                <Info className="h-3 w-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-xs text-xs">
              {tooltip}
            </TooltipContent>
          </Tooltip>
        )}
        <SourceBadge source={source} detail={sourceDetail} />
      </div>
      {children}
    </div>
  );
}

/**
 * Converte o texto digitado em número; vazio/inválido → undefined.
 * - Campos decimais aceitam vírgula ou ponto como separador decimal (7,35 / 7.35).
 * - Campos inteiros (leucócitos, plaquetas) ignoram separador de milhar (250.000).
 */
export function parseNum(s: string, integer = false): number | undefined {
  const t = s.trim();
  if (t === "") return undefined;
  const normalized = integer ? t.replace(/[.,\s]/g, "") : t.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return undefined;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : undefined;
}

export function isOutOfRange(value: string, min?: number, max?: number, integer = false): boolean {
  if (value.trim() === "") return false;
  const n = parseNum(value, integer);
  if (n === undefined) return true;
  return (min !== undefined && n < min) || (max !== undefined && n > max);
}

export function NumField({
  label,
  unit,
  value,
  onChange,
  required,
  tooltip,
  min,
  max,
  placeholder,
  altered,
  integer,
  source,
  sourceDetail,
}: {
  label: string;
  unit?: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  tooltip?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  /** Realça o campo quando a variável pontuou no último cálculo. */
  altered?: boolean;
  /** Valor inteiro (ignora separador de milhar). */
  integer?: boolean;
  source?: FieldSource;
  sourceDetail?: string;
}) {
  const invalid = isOutOfRange(value, min, max, integer);
  return (
    <Field label={label} required={required} tooltip={tooltip} source={source} sourceDetail={sourceDetail}>
      <div className="relative">
        <Input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.,-]/g, ""))}
          placeholder={placeholder ?? "—"}
          aria-invalid={invalid}
          className={`h-8 text-sm ${unit ? "pr-14" : ""} ${
            invalid
              ? "border-destructive focus-visible:ring-destructive"
              : altered
                ? "border-warning/70 bg-warning/5"
                : source
                  ? "border-sky-300 bg-sky-50/60"
                  : ""
          }`}
        />
        {unit && (
          <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[10px] font-medium text-muted-foreground">
            {unit}
          </span>
        )}
      </div>
      {source && sourceDetail && <p className="text-[10px] text-sky-700">{sourceDetail}</p>}
      {invalid && (
        <p className="text-[11px] text-destructive">
          Valor fora do intervalo plausível
          {min !== undefined && max !== undefined ? ` (${min.toLocaleString("pt-BR")}–${max.toLocaleString("pt-BR")})` : ""}.
        </p>
      )}
    </Field>
  );
}

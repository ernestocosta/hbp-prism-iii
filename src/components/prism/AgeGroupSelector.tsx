import { AGE_GROUP_LABELS, type AgeGroup } from "@/lib/prism3";

interface AgeGroupSelectorProps {
  value: AgeGroup | "";
  onChange: (v: AgeGroup) => void;
}

/** A UTI Pediátrica só recebe a partir de 1 mês: as faixas neonatais ficam fora da tela. */
const OPTIONS: { value: AgeGroup; hint: string }[] = [
  { value: "infant", hint: "Lactente" },
  { value: "child", hint: "Criança" },
  { value: "adolescent", hint: "Adolescente" },
];

export function AgeGroupSelector({ value, onChange }: AgeGroupSelectorProps) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Faixa etária">
      {OPTIONS.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            onClick={() => onChange(opt.value)}
            aria-checked={active}
            className={`flex flex-col items-start rounded-md border px-3 py-1.5 text-left transition-colors ${
              active
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-border bg-card text-foreground hover:border-primary/50 hover:bg-accent/40"
            }`}
          >
            <span className="text-xs font-semibold leading-tight">{AGE_GROUP_LABELS[opt.value]}</span>
            <span
              className={`text-[10px] leading-tight ${active ? "text-primary-foreground/80" : "text-muted-foreground"}`}
            >
              {opt.hint}
            </span>
          </button>
        );
      })}
    </div>
  );
}

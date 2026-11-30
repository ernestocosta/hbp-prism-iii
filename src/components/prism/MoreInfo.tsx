import { useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

export function MoreInfo() {
  const [open, setOpen] = useState(false);
  return (
    <Card className="border-border/70 print:hidden">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-left">
            <div className="flex items-center gap-2.5">
              <div className="grid h-7 w-7 place-items-center rounded-md bg-primary/10 text-primary">
                <Info className="h-4 w-4" />
              </div>
              <span className="text-sm font-semibold text-foreground">Sobre o escore e referências</span>
            </div>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-4 border-t border-border/60 px-4 py-4 text-xs text-muted-foreground">
            <section>
              <h3 className="mb-1 text-sm font-semibold text-foreground">Como funciona</h3>
              <p>
                O escore soma pontos de <strong>14 variáveis fisiológicas</strong> (PA sistólica e diastólica, FC, FR,
                PaO₂/FiO₂, PaCO₂, Glasgow, reação pupilar, TP/TTPa, bilirrubina, potássio, cálcio, glicose e
                bicarbonato), com limites diferentes para <strong>&lt; 1 ano</strong> e <strong>≥ 1 ano</strong> (máximo
                de 76 pontos).
              </p>
              <p className="mt-1">
                A <strong>probabilidade estimada de óbito</strong> segue a mesma fórmula da calculadora Neoped,
                referência adotada pela UTIP: logit = −5,40 + 0,16 × escore; probabilidade = 1 / (1 + e<sup>−logit</sup>
                ).
              </p>
            </section>
            <section>
              <h3 className="mb-1 text-sm font-semibold text-foreground">Período de coleta</h3>
              <ul className="list-disc space-y-1 pl-4">
                <li>Sinais vitais (PAS, PAD, FC e FR): primeira aferição na admissão na UTI.</li>
<li>Exames e demais variáveis: valores mais críticos nas primeiras 24 horas de internação na UTI.</li>
                <li>Variáveis não medidas são consideradas normais (0 ponto).</li>
                <li>FR = 0 corresponde a apneia (5 pontos).</li>
                <li>TP/TTPa: razão paciente/controle; pontua se &gt; 1,5 × o controle.</li>
                <li>Bilirrubina: no método original, pontua apenas em maiores de 1 mês.</li>
                <li>Glasgow: não pontuar se o rebaixamento for por sedação/analgesia.</li>
                <li>
                  Potássio entre 3,0 e 3,5 mEq/L = 0 ponto, como no Neoped (na tabela original de 1988, 1 ponto) —
                  pendente de validação com a equipe médica.
                </li>
              </ul>
            </section>
            <section>
              <h3 className="mb-1 text-sm font-semibold text-foreground">Referências</h3>
              <ul className="list-disc space-y-1 pl-4">
                <li>
                  Pollack MM, Ruttimann UE, Getson PR. Pediatric risk of mortality (PRISM) score. Crit Care Med.
                  1988;16(11):1110-1116.
                </li>
                <li>Calculadora PRISM do Neoped — referência indicada pela equipe médica da UTIP do HBP.</li>
              </ul>
            </section>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

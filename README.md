# PRISM III — Escore de Risco Pediátrico

Calculadora do escore PRISM III (Pediatric Risk of Mortality) para a UTI Pediátrica, integrada ao prontuário eletrônico: identifica o paciente aberto no PEP, sugere os dados do Soul MV, calcula o escore e a probabilidade de óbito e gera relatório em PDF.

> Sistema do Hospital Beneficente Portuguesa do Pará (HBP), usado pela UTI Pediátrica. Código publicado como portfólio, com autorização da instituição. Dados de pacientes, credenciais e endereços internos foram removidos.

## O problema

O PRISM III é calculado na admissão da UTI Pediátrica a partir de 17 variáveis clínicas e laboratoriais, com faixas que mudam conforme a idade. Feito à mão ou em calculadoras externas, o cálculo é lento, sujeito a erro de faixa e não fica registrado junto ao atendimento.

## O que o sistema faz

- **Abre direto do prontuário.** A calculadora fica no menu de Pediatria do PEP e identifica sozinha o atendimento que o médico está vendo, sem digitar número e sem login próprio.
- **Sugere os dados do Soul MV** (paciente, idade, exames e sinais vitais da admissão), marcando o que veio automaticamente para o médico conferir.
- **Calcula o escore PRISM III** por faixa etária (a partir de 1 mês), mostrando a contribuição de cada variável.
- **Probabilidade de óbito** com as covariáveis do modelo (escore neurológico e não neurológico, idade, procedência, RCP, câncer, sistema primário).
- **Relatório em PDF** e **histórico de avaliações** por atendimento.

## Modelo clínico

| Item | Fonte |
| --- | --- |
| Escore (17 variáveis, faixas por idade) | Pollack MM, Patel KM, Ruttimann UE. *Crit Care Med* 1996;24(5):743-752 |
| Probabilidade de óbito | Pollack MM et al. *Pediatr Crit Care Med* (modelo publicado) |

Regras: sinais vitais da primeira aferição na admissão da UTIP; variáveis não informadas contam como normais (0 ponto). O cálculo segue a calculadora de referência indicada pela médica responsável pela UTIP.

## Arquitetura

```mermaid
flowchart LR
    PEP[PEP do Soul MV] -- abre --> F[SPA React<br/>Nginx]
    F -- /api --> A[API Node/Express]
    A -- leitura --> O[(Oracle Soul MV<br/>atendimento, exames, sinais vitais)]
    A --> P[(PostgreSQL<br/>histórico de avaliações)]
```

## Stack

| Camada | Tecnologia |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| API | Node.js, Express, `oracledb`, `pg` |
| Infra | Docker Compose, Nginx, CI/CD no GitLab |

## Decisões técnicas

- **Sem login, sem digitar atendimento.** A identificação do paciente vem do contexto do PEP, o que tirou o principal atrito para a equipe usar a ferramenta durante a admissão.
- **Sugestão, não preenchimento cego.** Tudo o que vem do MV é marcado como automático e pode ser corrigido antes de calcular.
- **Regras clínicas isoladas** em módulos puros (`lib/`), separadas da interface, para facilitar validação com a equipe médica.

## Como rodar

Pré-requisitos: Docker e Docker Compose.

```bash
docker compose up -d --build
```

Para desenvolvimento do front sem a API:

```bash
npm install
npm run dev
```

## Estrutura

```
src/
  components/prism/   formulário por faixa etária, resultado, histórico, resumo do MV
  lib/                cálculo do escore, idade, atendimento, exportação em PDF
api/                  API de integração com o Soul MV e histórico
```

## Autor

**Ernesto Brito Costa** — Desenvolvedor Full Stack no HBP
[LinkedIn](https://www.linkedin.com/in/ernestobritocosta) · [Portfólio](https://ernestocosta.com)

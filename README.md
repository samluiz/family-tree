# Arquivo da Família

Arquivo genealógico editorial construído com **Astro** e um *vault* estruturado em Markdown + YAML, publicado automaticamente no **GitHub Pages**.

**Site ao vivo:** https://samluiz.github.io/family-tree/

## Visões incluídas

- **Árvore (`/`)** — Gráfico em leque (fan chart) interativo em tela cheia com zoom/pan/pinch, controle de gerações (2–8), alternância de pistas (`Mostrar pistas` / `Ocultar pistas`), busca rápida (`Ctrl+K`) e painel lateral / bottom sheet no celular.
- **Artefatos (`/artefatos`)** — Catálogo editorial das fontes documentais (certidões, TJ-PI, FamilySearch `GRQV-7WP` e `LYVM-MCV`, *Lian Boutique* 1979 e relatos orais).
- **Tempo (`/tempo`)** — Linha do tempo cronológica (~1857 até o presente) filtrável por tipo de evento.
- **Lugares (`/lugares`)** — Mapa estilizado do Piauí destacando Teresina, União, Parnaíba, Campo Maior e Picos.
- **Resumo (`/resumo`)** — Cobertura por geração, panorama dos quatro ramos e lista compartilhável **"Você conhece essa história?"** para o grupo da família no WhatsApp.

## Estrutura do `vault/`

```text
vault/
├── Family_Tree.md          # Visão consolidada por geração
├── Research_Log.md         # Diário de pesquisa (inclui resultados negativos)
├── Open_Questions.md       # Perguntas em aberto priorizadas
├── Unresolved_Persons.md   # Pistas e troncos ainda não conectados
├── sources.json            # Catálogo estruturado de fontes
├── unresolved.json         # Perguntas abertas e pistas para o app
└── people/
    └── *.md                # Uma pessoa por arquivo com frontmatter YAML validado por Zod
```

## Como adicionar uma nova pessoa

1. Crie um arquivo `vault/people/nome-sobrenome.md`:

```yaml
---
id: nome-sobrenome
name: Nome Completo
shortName: Nome Curto
generation: 4
branch: borges-leal # root | borges-leal | cardoso-rocha | rego | brito
side: paternal      # root | paternal | maternal
ahnentafel: 8       # opcional (posições diretas 1–255)
living: false
confidence: provavel # provado | provavel | possivel | desconhecido
birthDate: "1910-05-12" # OMITIR se living: true
birthPlace: Teresina, Piauí
parents: []
siblings: []
sources: []
openQuestions: []
tags: []
---

Notas biográficas e pistas de pesquisa em Markdown.
```

2. Rode `npm run build && npm run privacy-check`.

## Modo Privacidade (obrigatório)

- **Build público (padrão, `PRIVATE_BUILD !== 'true'`):** para qualquer pessoa com `living: true`, datas exatas de nascimento/falecimento e locais específicos são automaticamente removidos do `dist/` (mantendo apenas nome, parentesco e estado `Piauí`).
- **Build privado local:** crie um arquivo gitignorado `vault/private.local.json` com os overrides por `id` e rode `npm run build:private`.
- **Nunca commite** datas exatas de pessoas vivas neste repositório público.
- O script `scripts/verify-privacy.mjs` audita o `dist/` após cada build (e também no GitHub Actions).

## Desenvolvimento local

```bash
npm install
npm run dev
```

Build de produção + auditoria de privacidade:

```bash
npm run build && npm run privacy-check
```

## Envio nativo de pistas (`worker/`)

O site inclui um modal/bottom-sheet nativo (**Enviar pista**) integrado ao painel lateral de cada pessoa, à busca rápida (`Ctrl+K`) e à seção **“Você conhece essa história?”** em `/resumo`.

- Enquanto a variável de repositório `PUBLIC_CLUE_ENDPOINT` não está configurada, o formulário valida normalmente e oferece o botão **“Copiar texto da pista”** para envio manual.
- Quando `PUBLIC_CLUE_ENDPOINT` aponta para o Cloudflare Worker em [`worker/`](./worker/README.md), cada envio cria automaticamente uma GitHub Issue com a label `pista-familia` em `samluiz/family-tree`.

## Deploy

O workflow `.github/workflows/deploy.yml` faz build, executa a auditoria de privacidade e publica automaticamente no GitHub Pages a cada push em `main`.

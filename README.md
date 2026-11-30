# DOMINION — Administração de Civilização

Jogo de estratégia em tempo real, gestão de recursos e construção de civilizações (*City Builder / RTS / 4X incremental*) para navegador, desenvolvido em **React + TypeScript + Vite + Tailwind CSS + Zustand + HTML5 Canvas**.

O jogador inicia com uma pequena vila em um continente procedural, gerencia cidadãos e cadeias produtivas através de diferentes eras, defende sua Prefeitura contra nações rivais controladas por IA e avança até a construção de um **Porto Espacial**.

---

## Estado Atual do Projeto

> **Status geral:** Protótipo jogável em estágio avançado — **Eras 1 a 4 implementadas e jogáveis** no planeta inicial (`terra-01`), com verificação de tipos (`typecheck`) passando sem erros. A **Era 5 (Domínio Planetário)** e a **integração de áudio/sprites** são os principais itens pendentes.

### Resumo por Etapa (baseado em [`SPEC.md.txt`](./SPEC.md.txt))

| Etapa / Frente | Status | Resumo do que existe hoje |
| :--- | :---: | :--- |
| **Etapa 1 — Era 1: Vila** | Concluída | Prefeitura, Cabana, Serraria, Pedreira, Muro Defensivo (evoluível), Torre de Guarda, coleta manual/por aldeões de Madeira e Pedra, população e game loop determinístico. |
| **Etapa 2 — Era 2: Área Rural** | Concluída | Solos férteis, Fazenda, Silo Agrícola, Moinho, Casa Rural, Mercado (comércio interno), consumo de alimento por cidadão e estado de fome. |
| **Etapa 3 — Era 3: Cidade & Metrópole** | Concluída | Extração de Cobre e Ferro, Siderúrgica (refino de Aço), rede de Energia Elétrica (Usina + déficit/eficiência), Prédio Residencial, Arranha-Céu e tropas de Aço. |
| **Etapa 4 — Era 4: Nação / País** | Concluída | Minas de Ouro e Escavadora de Diamante, Laboratório Nacional, Árvore Tecnológica (6 tecnologias), política fiscal (Impostos e PIB) e construção do **Porto Espacial**. |
| **Sistemas RTS, Demografia & IA Rival** | Concluída (além da spec original) | Unidades controláveis, seleção em caixa (*marquee*), sistema de Capitão com aura, ciclo de vida familiar, 5 nações rivais com expansão/raids e 4 dificuldades. |
| **Etapa 5 — Era 5: Domínio Planetário** | Pendente | Estrutura de dados já preparada para múltiplos planetas (`planets: Record<string, PlanetState>` e `EraId = 5`), mas sem mapa estelar, colonização ou rotas interplanetárias. |
| **Áudio & Efeitos Sonoros (SFX)** | Parcial (assets prontos) | Pacote completo em `dominion_sfx_pack_v2/` (Web Audio API + 25 `.wav` + preview), porém ainda não copiado para `public/sfx/` nem conectado aos eventos em `src/`. |
| **Sprites / Arte 2D Dedicada** | Parcial (referências) | Referências visuais reunidas em `referencias-visuais/`; renderização atual é 100% procedural em HTML5 Canvas 2D (`MapCanvas.tsx`). |
| **Testes Automatizados & Lint** | Pendente | Apenas `tsc --noEmit` configurado; sem suíte de testes unitários/E2E ou ESLint no momento. |

---

## O que Já Está Implementado

### Economia, Recursos e Progressão (Eras 1–4)
- **8 recursos com progressão por era e raridade:** Madeira, Pedra, Alimento (Era 1/2), Cobre, Ferro, Aço (Era 3), Ouro e Diamante (Era 4).
- **21 tipos de construções** (incluindo Prefeitura evoluível até o nível 4, extratores com regra de proximidade territorial de até 8 tiles, bônus de terreno e adjacência, e Muros com upgrade em 3 níveis: *Paliçada de Madeira → Muralha de Pedra → Muralha de Aço Fortificada*).
- **Energia Elétrica:** geração e consumo em MW, com impacto na eficiência industrial em caso de déficit.
- **Economia Nacional:** alíquotas de imposto (*Baixo 5%*, *Equilibrado 10%*, *Alto 20%*) afetando arrecadação de Ouro, produtividade e natalidade, além de cálculo de **PIB**.
- **Árvore Tecnológica (6 pesquisas):** *Muralhas Reforçadas*, *Agronomia Moderna*, *Metalurgia Avançada*, *Doutrina de Guerra*, *Escavação Profunda* e *Propulsão Espacial* (pré-requisito para o Porto Espacial).
- **Mercado:** troca direta entre recursos com taxa operacional de 20%.

### Mapa Procedural, RTS e Combate
- **Mapa continental `96×66` tiles** com geração procedural por *seed*, contendo biomas (*Planície, Floresta, Rocha, Água, Solo Fértil, Deserto, Tundra, Pântano*) e depósitos finitos de minérios.
- **6 tipos de unidades aliadas:** *Aldeão, Milícia, Soldado, Cavalaria, Infantaria de Aço e Cavalaria Blindada*.
- **Sistema de Capitão:** promoção de uma unidade militar com bônus próprios e aura de ataque/defesa em raio de `6.5` tiles.
- **5 Nações Rivais com IA:** *República do Deserto*, *Império de Ferro*, *Confederação do Pântano*, *Reino das Montanhas* e *Horda Dourada*, com cidadelas, postos avançados, acampamentos de estrada, escalada de tier tecnológico, construção de novos postos avançados e incursões coordenadas.
- **4 Níveis de Dificuldade:** *Explorador*, *Estrategista*, *Conquistador* e *Imperador*, além de configurações para aldeões autônomos, fuga inteligente e efeitos visuais de combate.
- **Condições de fim de partida:** vitória ao derrotar todas as nações rivais (com opção de continuar construindo o Porto Espacial) e derrota se a Prefeitura cair.

### Demografia e Crônica
- Cidadãos individuais com nome, gênero, aparência procedural, idade e estágios de vida (*criança → adulto → idoso*), casamentos, nascimentos, mortes naturais/em combate e registro histórico de eventos (*Crônica*).

### Renderização, Interface e Persistência
- **HTML5 Canvas 2D a 60fps** (`src/components/MapCanvas.tsx`) com interpolação suave de movimento, câmera com zoom/pan, seleção por clique ou caixa (*marquee*), minimapa interativo, auto-tiling de muros, pings de comando e efeitos de combate.
- **HUD flutuante modular:** barra superior de recursos/velocidade (`PAUSE`, `1x`, `2x`, `5x`), dock inferior de comandos RTS, catálogo de construção, painel inspetor contextual, modal de tecnologia, modal de configurações e modal de vitória/derrota.
- **Save/Load v4:** salvamento automático em `localStorage` (`civ-dominion-save-v4`) e exportação/importação de arquivos JSON com validação estrutural completa em `src/engine/saveSystem.ts`.

---

## Pontos Pendentes e Próximos Passos

1. **Integrar o pacote de áudio (`dominion_sfx_pack_v2/`):** copiar `dominion_sfx_pack_v2/sfx/` para `public/sfx/`, mover `soundManager.ts` para `src/` e disparar os sons em coleta, construção, combate, seleção de unidades, evolução de era e UI.
2. **Implementar a Etapa 5 (Domínio Planetário):** tela/mapa estelar desbloqueada pelo Porto Espacial, geração de novos planetas com modificadores próprios de recursos, envio de missões de colonização e rotas logísticas entre planetas.
3. **Evolução visual (sprites/animações):** avaliar a migração ou composição de sprites baseados em `referencias-visuais/` e, se necessário, modularizar `src/components/MapCanvas.tsx` (atualmente com ~7.200 linhas) em renderizadores menores por camada (terreno, construções, unidades, minimapa, efeitos).
4. **Qualidade e manutenção:** adicionar testes unitários para a simulação econômica/combate/save (`src/engine/`) e configurar linting (ESLint).

---

## Stack Tecnológica

- **Linguagem:** TypeScript 5 (`strict` mode)
- **UI & Build:** React 18 + Vite 6
- **Estilização:** Tailwind CSS 3 + Lucide React
- **Estado Global:** Zustand 5 (com persistência em `localStorage`)
- **Renderização:** HTML5 Canvas 2D

---

## Estrutura do Repositório

```text
.
├── index.html                  # Entrada HTML (DOMINION // Administração de Civilização)
├── package.json                # Dependências e scripts Vite/TypeScript
├── SPEC.md.txt                 # Especificação original do projeto por etapas
├── src/
│   ├── App.tsx                 # Layout principal, loop de sub-ticks e atalhos globais
│   ├── types/game.ts           # Tipagens globais (eras, recursos, unidades, IA, save v4)
│   ├── data/                   # Catálogos estáticos (buildings, resources, units, tech, difficulty)
│   ├── engine/
│   │   ├── mapGenerator.ts     # Geração procedural do continente, biomas, minérios e rivais
│   │   ├── simulation.ts       # Economia, energia, impostos, construções, IA rival e ticks
│   │   ├── unitsSimulation.ts  # Movimentação, coleta, combate, autonomia e demografia
│   │   └── saveSystem.ts       # Serialização e validação do Save v4
│   ├── store/
│   │   └── useGameStore.ts     # Estado global Zustand e ações do jogador
│   └── components/             # TopHud, MapCanvas, CommandDock, BuildMenu, InspectorPanel e modais
├── dominion_sfx_pack_v2/       # Pacote de SFX (Web Audio API + .wav + preview.html) ainda não integrado
├── referencias-visuais/        # Referências visuais para unidades e animações
├── public/                     # Diretório de assets estáticos (atualmente vazio)
└── sfx/                        # Diretório reservado para SFX (atualmente vazio)
```

---

## Controles e Atalhos

| Ação | Controle / Tecla |
| :--- | :--- |
| Mover câmera | `W` `A` `S` `D` / Setas / Arrastar / Clique no Minimapa |
| Zoom | Roda do mouse |
| Selecionar unidade(s) | Clique ou arrastar caixa (*marquee*) com botão esquerdo |
| Mover / Coletar / Atacar | Botão direito do mouse com unidades selecionadas |
| Pausar / Retomar | `Espaço` |
| Catálogo de Construção | `B` |
| Árvore Tecnológica | `T` |
| Painel de Intel / Crônica | `L` |
| Focar Prefeitura | `H` |
| Selecionar Aldeões Ociosos | `I` |
| Selecionar Exército | `E` |
| Focar Capitão | `C` |
| Modo Demolir | `X` |
| Atalhos rápidos de ferramenta/construção | `1` (Selecionar), `2`–`4` (Era 1), `5`–`9` (Era 2) |
| Cancelar ferramenta / Fechar janelas | `Esc` |

---

## Como Executar Localmente

**Pré-requisitos:** Node.js 18+ e npm.

```bash
# 1. Instalar dependências
npm install

# 2. Iniciar servidor de desenvolvimento
npm run dev
```

### Outros scripts disponíveis

```bash
# Verificação de tipos TypeScript (sem emitir arquivos)
npm run typecheck

# Build de produção (typecheck + Vite build)
npm run build

# Visualizar build de produção localmente
npm run preview
```

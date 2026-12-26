# Computer use da Zylara vs. Muse (Meta) e Grok Bot — avaliação de lacunas

> **Status**: avaliação feita em 2026-12-26 a partir de uma execução real de computer use
> nesta máquina (Windows, desktop local). Documento de opinião/avaliação, sem alteração de código.
> **Escopo**: loop de computer use do agente — observação, ação e controle de janelas no desktop;
> comparação qualitativa com o Muse (Meta) e o Grok Bot.
> **Fora de escopo**: benchmark medido. Não operei Muse nem Grok Bot diretamente; a comparação
> deles é por descrição pública de produto e deve ser tratada como referência, não como medição.
> **Atualização 2026-12-26 (verificação no código)**: a §6 revisa este documento contra o código
> real — confirma o que procede, corrige §2.4 (comportamento intencional), §2.6/§3 (perfil do
> browser é isolado por conversa, verificado) e reclassifica as prioridades da §4. Plano de
> execução em `docs/goals/computer-loop/PLAN.md`.

---

## §0. Evidência da sessão (o que foi executado de fato)

Tarefa: abrir o navegador e minimizá-lo usando computer use.

1. **Observação inicial do desktop** — árvore de acessibilidade com refs `e1…e60` (janela ativa,
   barra de tarefas, relógio), geração (`generation`) e screenshot anotada.
2. **Tentativa de ativar o Edge pela barra de tarefas** — 3 cliques no ícone da barra de tarefas
   (`e12`) não trouxeram o Edge para frente; a janela ativa continuou sendo a Zylara.
3. **Abertura pelo menu Iniciar** — clique em "Iniciar" → card "Microsoft Edge" → a janela
   "Nova guia - Pessoal — Microsoft Edge" apareceu em primeiro plano (2ª janela do Edge).
4. **Minimizar** — clique no botão "Minimizar" da janela do Edge; a observação seguinte confirmou
   a Zylara de volta como janela ativa e o Edge ainda em execução na barra de tarefas.
5. **Interrupção por troca de modo** — um clique em "Iniciar" foi abortado com
   `COMPUTER_MODE_CHANGED` porque a mudança de modo invalidou a geração em espera; foi preciso
   reobservar antes de continuar.

---

## §1. Onde a Zylara já está em pé de igualdade (ou acima)

- **Refs grounded** (`e1…e60`) sobre a árvore de acessibilidade + coordenadas em resolução
  real — melhor que puro pixel-por-coordenada, que é o padrão de quase todo computer use de
  consumidor.
- **Amplitude de operações**: click, double/right click, drag, scroll, hover, type, key,
  clipboard, upload, download, tabs, navigate, extract, wait.
- **Camada de segurança e permissão**: modos Observe / Ask every action / Automatic, deny lists,
  sensitive-window guards, limites por ação/hora e auditoria — mais estrutura que bots de
  consumidor, que costumam ser tudo-ou-nada.
- **Dois alvos** (`desktop` e `browser` controlado) com painéis próprios e posse/controle
  serializados (ver `docs/COMPUTER.md`).

---

## §2. Lacunas observadas na prática

1. **Ativação de janela é frágil.** Cliques no ícone da barra de tarefas não trouxeram o Edge
   para frente; só funcionou pelo menu Iniciar. Falta operação semântica de
   `focus window` / `list windows` / `minimize` por handle, em vez de depender de pixel da
   taskbar.
2. **Observação com teto fixo.** Veio sempre `Elements: 60`, com duplicatas (itens "Sistema"
   repetidos; pares "Minimizar/Restaurar/Fechar" de duas janelas) e misturando elementos da
   barra de tarefas com a janela ativa. Na janela do Edge a árvore trouxe só chrome e favoritos —
   o corpo da página não apareceu; para conteúdo web seria preciso o alvo `browser` ou `extract`.
3. **Sem espera inteligente nem diff.** Cada ação é "click → re-observe manual". O retorno
   `clicked (x, y)` não confirma efeito. Não existe predicado do tipo "espera até o elemento X
   aparecer / até o título da janela mudar" — só `wait` por ms. É o que deixa o loop lento e
   caro em tokens.
4. **Latência e aprovação.** O `COMPUTER_MODE_CHANGED` abortou um clique em espera porque a
   mudança de modo invalidou a geração; em "Ask every action" cada passo vira round-trip de
   aprovação + reobservação. Muse/Grok operam em loop contínuo, quase em tempo real.
5. **Sem fallback visual/OCR explícito.** Apps sem UIA (canvas, jogos — havia Minecraft na
   barra de tarefas) não teriam elementos; sobra screenshot puro, e não há operação que diga
   "procure este texto na tela".
6. **Um alvo por vez, sem paralelismo.** Não dá para agir/observar desktop e browser juntos.
   Também não foi verificado se o browser controlado herda o perfil logado do usuário — se não
   herdar, é a maior diferença de utilidade prática contra uma integração tipo Muse no navegador
   do próprio usuário.

---

## §3. Leitura sobre Muse (Meta) e Grok Bot

Referência de produto, não testada aqui:

- Operam em **loop contínuo de percepção-ação** (screenshot → ação → screenshot) com baixa
  latência e poucos round-trips por passo — é exatamente onde a Zylara perde hoje.
- Tendem a agir **dentro do navegador do usuário**, com extração de DOM/texto da página —
  a Zylara usa perfil isolado por conversa (ver `docs/COMPUTER.md`), o que é mais seguro mas
  reduz a utilidade prática em páginas autenticadas.
- São produtos de consumo, sem a estrutura de auditoria/política da Zylara.

---

## §4. O que priorizar para fechar a lacuna

1. `focus_window` / `minimize_window` / enumeração de janelas como API de primeira classe.
2. `observe` incremental: escopo só na janela ativa, paginação além de 60, dedupe e diff entre
   gerações.
3. `wait_for` (elemento, título, troca de app) + `act` em lote entre observações.
4. Fallback vision/OCR + busca por texto na tela.
5. `extract` textual de janela web direto no observe do desktop.

---

## §5. Resumo

A **base de segurança e grounding** já está acima do que Muse/Grok costumam oferecer; o que
falta é **fluidez de loop** (foco de janela confiável, espera declarativa, menos
round-trips) e **visão para conteúdo sem UIA**. Comparação não medida — a §6 registra a
verificação no código e o plano em `docs/goals/computer-loop/PLAN.md`.

## §6. Verificação no código (2026-12-26) e decisões

Auditoria do documento contra o backend real (`src-tauri/src/computer/**`,
`src-tauri/src/tools/code/computer.rs`, `db.rs`, `commands/computer.rs`) e plano em
`docs/goals/computer-loop/PLAN.md`.

### Confirmado
- **§2.1** — `win::activate` (`win.rs:197-211`) só tenta `SetForegroundWindow` 2× e não
  verifica o foco; o op `focus` exige `windowId`, mas o catálogo anunciado
  (`computer_observe`/`computer_act`) nunca devolve ids de janela (`computer_windows`
  virou legado não anunciado) e não há ops de minimizar/maximizar/restaurar.
- **§2.2** — a causa raiz é dupla: `MAX_OBSERVED_DESKTOP_ELEMENTS=60`/`MAX_ANNOTATED=40`
  no tool + `MAX_UIA_ELEMENTS=200` sobre a raiz do desktop inteiro (`collect_uia`) e
  filtro de papéis interativos apenas. Daí a mistura com a barra de tarefas, duplicatas
  e o corpo da página ausente.
- **§2.3** — `wait` é só sleep em ms; a mutação descarta a observação anterior inteira,
  sem diff nem confirmação.
- **§2.5** — não existe OCR nem busca por texto na tela.

### Corrigido
- **§2.6/§3 (perfil do browser)** — verificado: `browser.rs` usa `--headless=new` e
  `--user-data-dir` em `<app-data>/browser/<conversa>` (`launch_arguments`,
  `profile_dir`). O navegador controlado **não herdará** o perfil pessoal; é fronteira
  de segurança deliberada, como descrito em `docs/COMPUTER.md`. Login em site
  autenticado é feito assumindo o controle no painel **Browser** dentro desse perfil
  isolado (que persiste por conversa).
- **§2.4 (`COMPUTER_MODE_CHANGED`)** — não é defeito: `set_computer_mode_inner` grava o
  modo e chama `gate.request_takeover()`; `approve` cancela a aprovação pendente e
  devolve `COMPUTER_MODE_CHANGED` quando o modo efetivo mudou. Cancelar é o
  comportamento correto (a aprovação não pode sobreviver à troca de política); o atrito
  real vem de `ask` + reobservação obrigatória por passo — resolvido por `wait_for` com
  geração fresca, não afrouxando o cancelamento.
- **§4.3 ("act em lote")** — rejeitado: um lote quebraria a granularidade de uma
  aprovação/uma linha de auditoria/uma geração por ação. O `wait_for` devolve geração
  nova no sucesso, então o loop vira `act → wait_for → act` sem `computer_observe`
  intermediário.
- **§2.6 (paralelismo desktop+browser)** — rejeitado: posse e gates são por conversa e o
  desktop físico é exclusivo entre conversas.
- **§4.5 (extract automático no observe)** — adotado sob demanda (`op=extract`), não em
  toda observação (custo de tokens); `observe` tem `ocr:true` opcional.

### Lacunas adicionais encontradas no código (fora deste documento)
1. `observe` rejeitava `extract`/`tabs` do browser e qualquer op read-only além de
   `wait` (`action_allowed_in_mode`/`check_unified_capability`), contradizendo
   `docs/COMPUTER.md`.
2. `focus`/ops de janela validavam a janela ativa em vez da janela-alvo e escopavam o
   grant `app:` pelo app ativo.
3. `computer_act` era sempre contado como mutação pelo rate limit (`db.rs`), inclusive
   `wait`/`extract`/`wait_for`.
4. Até 6 consultas de janela ativa por ação (título + app em `guard_sensitive`,
   `computer_grant_target` e pós-aprovação); no Docker cada uma era um `docker exec`.
5. O texto do `observe` não informava a geometria da tela/origem virtual, apesar de a
   imagem chegar redimensionada e as coordenadas serem absolutas.

### Prioridade final (substitui §4)
1. Gestão de janelas de primeira classe: `list_windows`/`minimize`/`maximize`/`restore`/
   `focus` com ativação verificada e guarda na janela-alvo.
2. `observe` escopado na janela ativa, com dedupe, paginação (`offset`/`limit`), lista de
   janelas, geometria da tela e diff desde a observação anterior.
3. `wait_for` (desktop e browser) devolvendo geração fresca; `list_windows` e `extract`
   (UIA TextPattern) como leituras permitidas em `observe`.
4. `find_text` + `observe{ocr:true}` via OCR nativo do Windows (local), com fallback
   `COMPUTER_OCR_UNAVAILABLE`.
5. Correções de política/contabilidade: ops read-only fora do orçamento de mutação,
   guarda da janela-alvo, uma leitura de janela ativa por ação, paridade Docker.

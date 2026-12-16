# Contribuindo com o Zylara

Obrigado por querer melhorar o Zylara. Issues e pull requests são bem-vindos em português ou inglês. Como o app combina React/TypeScript, Tauri/Rust, contratos compartilhados e plugins, mudanças pequenas e acompanhadas dos testes adequados são mais fáceis de revisar.

## Antes de começar

- Para correções pequenas, abra uma issue ou procure uma existente antes de começar. Para mudanças maiores ou de comportamento, alinhe a proposta com o mantenedor em uma issue.
- Para vulnerabilidades, não abra uma issue pública: siga [`SECURITY.md`](SECURITY.md).
- Não inclua API keys, tokens, credenciais, dados pessoais, bancos locais, arquivos de configuração do usuário ou logs sem sanitização em issues e pull requests.
- Não é necessário assinar um CLA. Envie apenas contribuições que você tem o direito de submeter; as contribuições aceitas são distribuídas sob os termos MIT do projeto.

## Fluxo de contribuição

1. Faça um fork e crie uma branch baseada em `main`. Sugestões de prefixo: `feat/`, `fix/`, `docs/` ou `refactor/`. Não há formato obrigatório para mensagens de commit.
2. Mantenha cada pull request focado em uma mudança e explique o problema que ela resolve. Evite misturar refatorações sem relação.
3. Rode os testes e verificações relevantes descritos abaixo. Informe no PR o que foi executado e o que não foi possível executar.
4. Abra o pull request contra `main`, preencha o template e vincule a issue relacionada, se houver. O CI existente roda automaticamente; um maintainer revisa e decide sobre o merge.
5. Colaboradores externos devem trabalhar por forks. Não é necessário nem esperado receber permissão de escrita no repositório.

Não há convenção obrigatória de commits ou promessa de que toda solicitação será aceita. Mudanças de escopo amplo, contratos compartilhados e comportamento de segurança devem ser discutidos antes da implementação.

## Desenvolvimento e verificações

Pré-requisitos e configuração local estão descritos no [`README.md`](README.md). Para reproduzir os gates atuais do CI:

```bash
pnpm install --frozen-lockfile
pnpm plugin:check
pnpm i18n:check
pnpm typecheck
pnpm test
pnpm test:scripts
```

No backend, com as dependências nativas do Tauri instaladas para sua plataforma:

```bash
cd src-tauri
cargo test --lib plugins::
cargo check --lib
```

O workflow `Checks` exige as verificações do renderer e do backend. O workflow `Plugin package review` roda apenas para PRs que alteram pacotes `*.zplugin`; ele não é um gate global para todos os PRs. A build de instaladores não faz parte dos checks de cada PR.

## Convenções importantes do projeto

- Código e comentários novos devem ser escritos em inglês. Textos exibidos na interface devem usar i18n e manter as traduções em `src/locales/en`, `src/locales/pt-BR` e `src/locales/es`.
- Para mudanças de UI, preserve acessibilidade e os padrões de `docs/DESIGN.md`.
- Para mudanças na UI generativa, `data/genui-contract.json` é a fonte única: atualize também `data/genui-fixtures.json` e as implementações TypeScript e Rust. Consulte `docs/GENUI.md` e rode os testes correspondentes; divergências de paridade são intencionaismente detectadas.
- Para mudanças em plugins, `data/plugin-contract.json` e `data/plugin-manifest.schema.json` são contratos centrais. Regere os espelhos com `pnpm plugin:contract`, valide com `pnpm plugin:check` e revise permissões e superfícies de execução em `docs/PLUGINS.md`. Plugins trusted têm privilégios mais amplos e exigem análise explícita do mantenedor.
- Para alterações de provedores/modelos, consulte `docs/MODELS.md`; para arquivos, execução de código e skills, consulte `docs/FILES.md`.
- Não inclua artefatos locais de build, dumps, logs ou arquivos do ambiente pessoal, salvo quando a mudança exigir explicitamente um fixture versionado.

## Releases e controle do repositório

Releases são responsabilidade exclusiva do proprietário do repositório. PRs de contribuição não devem:

- alterar a versão em `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src/lib/appVersion.ts` ou `src-tauri/Cargo.lock`;
- criar tags `v*`, publicar/editar releases ou alterar workflows de release/CI sem aprovação explícita do proprietário.

O workflow atual publica automaticamente quando uma nova versão chega à `main`; ele também pode ser iniciado manualmente. Tags `v*` também acionam a publicação da imagem de computer use. Depois de aceitar uma contribuição, o proprietário decide se e quando atualiza a versão (por exemplo, com `pnpm version:set <versão>`) e inicia a release. Não inclua um bump de versão no PR normal.

### Configuração inicial no GitHub (proprietário)

1. Em **Settings → Branches → Add branch protection rule**, aplique a regra à branch `main`.
2. Ative **Require a pull request before merging**, exija uma aprovação e dispense aprovações antigas quando novos commits forem enviados.
3. Ative **Require status checks to pass before merging** e selecione `Checks / renderer` e `Checks / backend`. Exija que a branch esteja atualizada com `main` antes do merge. Não exija `Plugin package review` globalmente: esse workflow só roda quando um PR altera `*.zplugin`.
4. Bloqueie force-push e exclusão de `main`. Se a opção **Restrict who can push to matching branches** estiver disponível, limite-a às contas sob seu controle.
5. Decida se a regra também deve ser aplicada aos administradores. Se **Include administrators** estiver ativado, um bump de release feito por você também precisará passar pela regra (incluindo aprovação de outra conta autorizada). Se estiver desativado, todos os administradores podem ignorar a proteção; mantenha essa permissão apenas com contas sob seu controle.
6. Em **Settings → Collaborators and teams**, mantenha permissões `write`, `maintain` e `admin` apenas para contas de confiança sob seu controle. Qualquer conta com permissão de escrita pode iniciar manualmente o workflow `Release`; contas externas devem contribuir por forks.
7. Em **Settings → Code security and analysis**, habilite **Private vulnerability reporting** para ativar o canal indicado em [`SECURITY.md`](SECURITY.md).

As regras de branch, permissões e segurança são configurações do GitHub; este repositório não as consegue impor por arquivos locais. Os workflows existentes não são alterados por este guia.

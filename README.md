[# MV Anotações](https://88mvcodeup9.github.io/MV-Anotacoes/)

Um espaço simples, rápido e privado para escrever, organizar e consultar suas ideias.

O **MV Anotações** é um editor de notas em Markdown, com funcionamento **offline-first**: você não precisa criar conta, fazer login ou enviar suas anotações para a nuvem. O app roda diretamente no navegador e pode ser instalado no celular ou no computador como um aplicativo (PWA).

[## Conheça o app
](https://pdariusxvii.github.io/mv-collection-exposicao/#/projeto/mv-anotacoes)
<p align="center">
  <img src="CAPA/Captura%20de%20tela%20de%202026-12-07%2023-02-25.png" alt="Tela do MV Anotações com a lista de notas" width="210">
  <br>
  <strong>Organize todas as suas anotações em um só lugar.</strong>
  <br><br>
  <img src="CAPA/Captura%20de%20tela%20de%202026-12-07%2023-02-32.png" alt="Editor Markdown do MV Anotações" width="210">
  <br>
  <strong>Escreva com agilidade usando o editor Markdown.</strong>
  <br><br>
  <img src="CAPA/Captura%20de%20tela%20de%202026-12-07%2023-02-39.png" alt="Visualização de uma nota no MV Anotações" width="210">
  <br>
  <strong>Visualize suas notas formatadas de forma clara e confortável.</strong>
  <br><br>
  <img src="CAPA/Captura%20de%20tela%20de%202026-12-07%2023-02-44.png" alt="Ferramentas e organização do MV Anotações" width="210">
  <br>
  <strong>Encontre ferramentas para pesquisar, organizar e personalizar seu espaço.</strong>
</p>

### Por que usar o MV Anotações?

- **Privacidade por padrão:** as notas ficam armazenadas no navegador, sem servidor ou conta obrigatória.
- **Markdown de verdade:** escreva com agilidade e visualize o resultado formatado.
- **Organização prática:** use etiquetas, links entre notas, busca avançada, notas fixadas, arquivo e lixeira.
- **Funciona offline:** continue escrevendo mesmo sem conexão com a internet.
- **Feito para celular e desktop:** interface responsiva, modo foco e instalação como PWA.
- **Seus dados são exportáveis:** faça backups e exporte notas em formatos abertos.

## Recursos

- Editor Markdown com pré-visualização dividida ou em tela cheia e colagem sem limite de tamanho (texto inteiro da área de transferência, inclusive notas longas).
- Busca com operadores como `tag:estudo`, `is:fixada`, `has:tarefa`, `after:2026-01-01` e `before:2026-12-31`.
- Etiquetas, links entre notas no formato `[[nome da nota]]`, tarefas, tabelas, código e imagens.
- Calendário, nota diária, estatísticas e histórico de versões.
- Anexos e ferramenta de desenho.
- Modo foco e paleta de comandos com `Ctrl+K`.
- Importação de `.md`, `.txt`, `.json`, `.zip` e backups do Memos.
- Exportação em `.md`, `.txt`, `.html`, PDF, `.zip` e backup completo.
- Botão voltar adaptado para navegador, celular e PWA.

## Notas HTML (editor de código + prévia)

- **Sem limite de linhas:** o editor desenha só as linhas visíveis (testado com 200 mil linhas).
- Realce de HTML, CSS (`<style>`) e JavaScript (`<script>`), numeração de linhas, linha atual, busca com marcação.
- Atalhos: `Tab`/`Shift+Tab` recuo · `Ctrl+/` comentar · `Ctrl+D` duplicar · `Alt+↑/↓` mover linhas · `Ctrl+Shift+K` apagar linha · `Ctrl+G` ir para a linha · `Ctrl+Enter` nova linha · `!`+`Tab` modelo HTML5.
- Fecha tags (`<div>` → `</div>`), aspas e chaves automaticamente.
- **Prévia isolada** que executa seus `<script>`, carrega CDNs/fontes, mostra erros no **Console** (com link para a linha), mantém a rolagem ao atualizar, tem larguras Celular/Tablet/Desktop, "Auto" ligado/desligado e abre em nova aba.
- Arquivos: `preview-frame.html` + `js/preview-shim.js` (ponte da prévia), `js/ui/codeview.js` (editor), `js/domain/htmlsyntax.js` (realce).

## Acesse e instale

Se o projeto estiver publicado no GitHub Pages, acesse:

**[Abrir o MV Anotações](https://mvin2006.github.io/MV-Anotacoes/)**

No celular, abra o endereço no navegador e escolha **Instalar app** ou **Adicionar à tela inicial**. Depois disso, o MV Anotações poderá ser usado como um aplicativo, inclusive quando você estiver offline.

## Executar localmente

Pré-requisito: Node.js instalado.

```bash
npm install
npm run dev
```

Depois, abra [http://localhost:5173](http://localhost:5173).

Também é possível iniciar um servidor simples sem instalar dependências:

```bash
python3 -m http.server 5173
```

> O navegador não carrega os módulos ES do app quando `index.html` é aberto diretamente com `file://`. Use um servidor local, o GitHub Pages ou o arquivo único gerado abaixo.

Para gerar uma versão independente em um único arquivo:

```bash
npm run build:single
```

O resultado será `dist/MV-Anotacoes.html`, que pode ser aberto diretamente no navegador.

## Publicar no GitHub Pages

1. Crie um repositório, por exemplo `MV-Anotacoes`, e envie o conteúdo desta pasta para a branch `main`.

   ```bash
   git init
   git add .
   git commit -m "Publica o MV Anotações"
   git branch -M main
   git remote add origin https://github.com/mvin2006/MV-Anotacoes.git
   git push -u origin main
   ```

2. No GitHub, abra **Settings › Pages**.
3. Em **Build and deployment**, selecione **Deploy from a branch**, escolha `main` e a pasta `(root)`.
4. Salve e aguarde a publicação. O endereço será semelhante a `https://mvin2006.github.io/MV-Anotacoes/`.

Não há backend, API ou hospedagem paga obrigatória. O arquivo `.nojekyll` evita que o GitHub Pages processe arquivos do app com Jekyll.

## Privacidade e armazenamento

As notas são salvas no **IndexedDB do navegador**, associadas ao endereço em que o app foi aberto. Isso significa que:

- notas criadas em `localhost` não aparecem automaticamente no endereço publicado;
- notas do APK original precisam ser importadas por meio de um backup `.json`;
- limpar os dados do site pode apagar as notas locais;
- é recomendável fazer backups periodicamente em **Configurações › Backup completo (.json)**.

No navegador, arquivos exportados normalmente vão para a pasta Downloads. A exportação em PDF abre a janela de impressão; selecione **Salvar como PDF**.

## Atalhos

`Ctrl+N` nova nota · `Ctrl+K` paleta de comandos · `Ctrl+F` localizar/substituir · `Ctrl+/` editar/visualizar · `Ctrl+B` negrito · `Ctrl+I` itálico · `Ctrl+E` código · `Ctrl+Z/Y` desfazer/refazer · `Esc` fechar painel ou modo foco.

## Testes

```bash
npm test
npm run test:e2e
```

Os testes cobrem a lógica do editor, Markdown, formatação, histórico, busca, importação, exportação, ZIP, service worker e os principais fluxos da interface.

## Estrutura do projeto

```text
index.html                 página principal
css/app.css                estilos da aplicação
js/                        lógica, armazenamento e interface
  domain/                  Markdown, busca, histórico, estatísticas e exportação
  ui/                      editor, pré-visualização, painéis e desenho
icons/                     ícones do site e do PWA
CAPA/                      imagens de divulgação
dist/MV-Anotacoes.html     versão em arquivo único
scripts/                   servidor local, bundle e testes E2E
tests/                     testes unitários e de interface
```

## Créditos e licença

O projeto é inspirado em ideias presentes no Memos e no AFFiNE. Nenhum código desses projetos foi copiado para este repositório.

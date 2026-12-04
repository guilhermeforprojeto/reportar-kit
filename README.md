# Reportar Kit

Componente de **relato de problemas** para instalar em plataformas web que já têm login. A plataforma hospedeira fornece a sessão, as permissões e o e-mail confirmado de cada conta. O kit acrescenta:

- o botão **Reportar**, com captura de tela e marcação do problema;
- o **painel administrativo** da fila de relatos;
- os **e-mails de abertura e resolução**, com fila persistente e reenvio.

O frontend é um Web Component e funciona com HTML puro, Angular, React, Vue ou outro frontend web. O backend de referência é um roteador Express para **Node.js 24.15 ou superior**, com banco **SQLite**.

> **Para agentes de IA (skills, Claude Code, Codex):** este README é a referência de funções. Leia também [AGENTS.md](AGENTS.md), o [guia de integração](docs/integracao.md) e o [contrato HTTP](docs/api.md). Mantenha o kit genérico: marca, dados e regras da aplicação ficam no projeto hospedeiro.

---

## Mapa de funções

As funções se dividem em dois grupos de permissão, ambos definidos pela plataforma em `authenticate(req)`:

| Grupo | Quem é | Permissão | Onde usa |
| --- | --- | --- | --- |
| **A. Quem reporta** | Usuário logado e autorizado | `canReport: true` | Botão **Reportar** em qualquer página |
| **B. Quem analisa** | Equipe, suporte ou dev | `isAdmin: true` | Painel em `/reportar/admin` |

Uma conta logada **sem** `canReport` não vê o botão. Uma conta sem `isAdmin` **não acessa** o painel, a fila, as capturas nem as exportações. O servidor bloqueia, não só a interface.

### A. Quem reporta (usuário logado)

**Abrir um relato**
| Função | Detalhe |
| --- | --- |
| Botão Reportar | Aparece só para contas autorizadas (`GET /api/status` → `enabled`). Abre um diálogo modal acessível. |
| Tipo de relato | `BUG` (erro), `AJUSTE`, `IDEIA`, `DUVIDA` (dúvida) e `CONTEUDO_INDEVIDO` (conteúdo indevido). |
| Descrição | Obrigatória, de 3 a 5.000 caracteres. |
| Dados técnicos *(v1.2)* | Caixa "Incluir dados técnicos". Só com ela marcada o relato leva o diagnóstico descrito abaixo. **Ver o que será enviado** mostra o JSON exato antes do envio. |
| Página de origem | Envia o atributo `page` (padrão da rota, ex. `/pedidos/:id`) ou, se omitido, o `location.pathname`. |
| Número do relato | Após o envio, mostra "Relato #N registrado." O número é sequencial. |

**Print e anotações**
| Função | Detalhe |
| --- | --- |
| Captura automática | Ao abrir o diálogo, o kit fotografa a área visível da página, com limite de 1600 px no maior lado e tempo máximo de 4 s. Se falhar, sugere anexar um print. |
| Privacidade da captura | Campos de formulário (`input`, `textarea`, `select`), `[contenteditable]`, `iframe` e `video` **nunca** entram na captura. Regiões marcadas com `data-reportar-private` também ficam de fora. |
| Desligar captura | `capture="off"` no componente desativa a captura automática (use em telas sensíveis). O anexo manual continua disponível. |
| Anexar imagem | JPG, PNG ou WebP de até 6 MiB. A imagem é redimensionada para até 1600 px. |
| Ferramentas de marcação | **Traço livre** (riscar à mão) e **Retângulo** *(v1.1)* (destacar uma área). Funciona com mouse, dedo ou caneta. Vermelho, com espessura ajustada ao tamanho da imagem. |
| Desfazer *(v1.1)* | Remove a última marcação, até 20 passos. Atalho **Ctrl+Z** (ou **⌘Z**). |
| Limpar marcações | Volta à imagem original sem nenhuma marcação. |
| Remover captura | Envia o relato sem imagem. |
| Envio | A imagem final (com marcações) vai em JPEG, qualidade 85%. |

**Diagnóstico técnico** *(v1.2)*

O coletor começa a ouvir quando o módulo do widget carrega e guarda só os últimos eventos na memória do navegador. Nada sai do navegador sem a caixa "Incluir dados técnicos" marcada.

| O que coleta | Detalhe |
| --- | --- |
| Console | Últimos 30 `console.error` e `console.warn`, erros não tratados (`window.onerror`), promessas rejeitadas e falhas ao carregar imagem ou script. Mensagem, origem (arquivo:linha:coluna) e até 8 linhas de stack. |
| Rede | Últimas 30 requisições `fetch` ou XHR com status 4xx/5xx ou falha de rede: método, caminho, status e duração. As chamadas do próprio kit ficam de fora. |
| Trilha | Últimas 20 ações: páginas visitadas (inclusive em SPA, via `history`) e cliques em botões, links e abas, só com o rótulo do elemento. |
| Ambiente | Navegador e sistema, tela, densidade de pixels, idioma, fuso horário, tema claro/escuro, online/offline, tempo de carregamento, memória JS e atributo `version`. |
| Correlação | Último `X-Request-Id` (ou `X-Correlation-Id`) recebido pela página, para cruzar o relato com o log do servidor. |
| Plataforma | Dados extras da plataforma pelo gancho `getContext` (veja Instalar). |

**Privacidade (LGPD):** e-mails, CPF, CNPJ, JWT, tokens, `Authorization`/senhas e números com 8 dígitos ou mais são mascarados no navegador **e de novo no servidor**. Query string e fragmento das URLs são descartados. O kit nunca coleta corpo de requisição, cabeçalhos, cookies nem valores digitados em campos, e ignora cliques dentro de `data-reportar-private`. O servidor aceita só campos conhecidos, com até 32 KB por relato.

**Acompanhar**
| Função | Detalhe |
| --- | --- |
| Meus relatos | `GET /api/reports` lista só os relatos da própria conta, paginados, com busca opcional (`q`). |
| Detalhe do relato | `GET /api/reports/:number` mostra situação, descrição, resposta pública, rota e datas. A captura e as notas internas **não** aparecem para o autor. |
| E-mail de recebimento | Enviado ao e-mail confirmado quando o relato é aberto. |
| E-mail de resolução | Enviado com a resposta da equipe quando o relato é resolvido. |

**Proteções do envio**
- Repetir o envio com o mesmo `requestId` (UUID) não duplica o relato: devolve o mesmo número.
- Limite de 10 relatos novos por autor a cada 60 segundos.

### B. Quem analisa (equipe / admin)

**Fila e filtros**
| Função | Detalhe |
| --- | --- |
| Painel | `/reportar/admin`, para colocar no menu de suporte da plataforma. |
| Filtro por situação | **Todos**, **Pendentes** (Aberto + Em andamento), **Abertos**, **Em andamento**, **Resolvidos** e **Arquivados**. |
| Contadores *(v1.1)* | Cada opção do filtro mostra o total, ex. "Pendentes (12)". Os números acompanham a busca. |
| Busca *(v1.1)* | Procura na descrição, na página e nas notas internas, ou pelo número (`#42`). Atualiza a fila enquanto você digita. |
| Paginação | 30 por página (até 100 via API), com botão **Carregar mais**. |
| Recarregar | Atualiza a fila sem sair do relato aberto. |

**Analisar um relato**
| Função | Detalhe |
| --- | --- |
| Detalhe | Número, tipo, data, página, conta do autor (`authorId`), descrição e diagnóstico técnico (JSON). |
| Captura privada | Imagem servida só para admins (`/capture`), com as marcações do autor. Abre em tamanho real ao clicar. |
| Mudar situação | `Aberto`, `Em andamento` ou `Arquivado`. |
| Notas internas | Até 10.000 caracteres, visíveis só para a equipe. |
| Resolver | Ao escolher **Resolvido**, exige uma resposta pública (3 a 5.000 caracteres). O botão vira **Resolver e enfileirar e-mail**. `Resolvido` é definitivo e a ação é idempotente. |
| Diagnóstico técnico *(v1.2)* | Seção com o ambiente (navegador, sistema, tela, fuso, request ID…) e abas **Console**, **Rede**, **Trilha** e **Plataforma**, com contagem e "há quanto tempo". Abre na aba com erros. Inclui o JSON bruto. |
| Exportar relato | Download do relato individual em JSON. |

**Exportar a fila com o filtro ativo** *(v1.1)*
| Função | Detalhe |
| --- | --- |
| Botões **JSON** e **CSV** | Na barra da fila, em "Baixar o que o filtro mostra". |
| Respeita o filtro atual | Baixa **exatamente** o que o filtro e a busca mostram. Com **Pendentes** selecionado, o arquivo traz só os pendentes. Com **Resolvidos**, só os resolvidos. Com **Todos**, a fila inteira. |
| Todas as páginas | Inclui todos os relatos do filtro, não só os já carregados na tela. |
| Nome do arquivo | Indica filtro e data, ex. `relatos-pendentes-2026-12-04.json`. Com busca ativa, ganha `-busca`. |
| Formatos | JSON (completo, com `filter` e `total`, para integração) e CSV (separado por `;`, UTF-8 com BOM, pronto para o Excel em português). Textos que começam com `=`, `+`, `-` ou `@` são protegidos contra fórmula. |
| Conteúdo | Número, tipo, situação, descrição, página, autor, datas, resposta pública, notas internas e estado dos e-mails. O JSON leva o diagnóstico completo. O CSV resume em `navegador`, `erros_console`, `falhas_rede` e `ultimo_erro`. As capturas não entram no arquivo: vai só a indicação `hasCapture`. |
| Endpoint | `GET /api/admin/reports/export?status=PENDING&q=texto&format=csv`, só para admin. |

**E-mails ao autor**
| Função | Detalhe |
| --- | --- |
| Situação por envio | Para os eventos de abertura e resolução: *Na fila*, *Enviando*, *Nova tentativa agendada*, *Aceito pelo servidor de e-mail* ou *Falha no envio*, com a data de envio. |
| Motivo da falha | Endereço confirmado indisponível, recusa do serviço de e-mail ou envio interrompido. |
| Reenfileirar | Reenvia uma notificação que falhou. |
| Atualizar entregas | Reconsulta o estado dos envios. |

---

## Instalar na plataforma

Instale a versão marcada. O acesso SSH, inclusive em CI, precisa de leitura neste repositório.

```sh
npm install 'git+ssh://git@github.com/guilhermeforprojeto/reportar-kit.git#main'
```

Também dá para empacotar o clone com `npm ci && npm pack` e instalar o `.tgz` no projeto hospedeiro.

### 1. Conectar à sessão e ao e-mail

Registre o middleware de sessão existente **antes** do kit e **antes** do fallback da SPA. O mesmo usuário precisa ter o mesmo `id` nos dois adaptadores.

```js
import { createReportarKit } from 'reportar-kit';

const reportar = createReportarKit({
  databasePath: process.env.REPORTAR_DB,
  publicOrigin: process.env.REPORTAR_ORIGIN, // ex. https://portal.example.test
  appName: 'Portal',
  async authenticate(req) {
    const user = await accounts.findActiveById(req.session?.userId);
    if (!user) return null;
    return {
      id: String(user.id),
      canReport: user.permissions.includes('report:create'), // Grupo A
      isAdmin: user.permissions.includes('report:manage'),   // Grupo B
    };
  },
  async getRecipient(id) {
    const user = await accounts.findActiveById(id);
    return user?.emailVerified ? user.email : null;
  },
  smtp: {
    host: process.env.REPORTAR_SMTP_HOST,
    port: Number(process.env.REPORTAR_SMTP_PORT ?? 587),
    secure: process.env.REPORTAR_SMTP_SECURE === 'true',
    user: process.env.REPORTAR_SMTP_USER || undefined,
    pass: process.env.REPORTAR_SMTP_PASS || undefined,
    from: process.env.REPORTAR_SMTP_FROM,
  },
});

app.use('/reportar', reportar.router);
reportar.worker.start();
// No encerramento: pare de aceitar requisições e aguarde reportar.close().
```

Se a plataforma já tem um provedor de e-mail, troque `smtp` por `sendMail({ to, subject, text, messageId })`. A função deve lançar erro se o provedor recusar a mensagem e repassar o `messageId` nas novas tentativas.

Use um arquivo SQLite em diretório privado e persistente, criado antes de montar o kit. Veja o guia para [Express, NestJS e outros backends](docs/integracao.md).

### 2. Inserir o botão e o painel

No layout autenticado:

```html
<script type="module" src="/reportar/assets/widget.js"></script>
<reportar-widget page="/pedidos/:id" version="2026.11"></reportar-widget>
```

| Atributo / recurso | Uso |
| --- | --- |
| `page` | Padrão da rota. Em SPA, atualize ao navegar. Omita só se o caminho real não tiver dados pessoais. |
| `version` | Versão da plataforma, enviada no diagnóstico. |
| `capture="off"` | Desliga a captura automática. |
| `diagnostics` | Escolhe o que o diagnóstico leva: `console`, `network`, `trail` (separados por espaço). `diagnostics="off"` envia só o ambiente. Sem o atributo, leva tudo. |
| `data-reportar-private` | Em qualquer elemento da página, exclui a região da captura. |
| `--reportar-accent` | Cor do botão. |
| `--reportar-bottom` | Distância do botão até a base da tela. |
| `--reportar-z-index` | Camada do botão. |

Coloque um link para **`/reportar/admin`** no menu de suporte. Se mudar o prefixo, atualize o endereço do módulo e o link.

#### Dados extras da plataforma (`getContext`)

Para anexar dados da sua plataforma ao diagnóstico, defina uma função no elemento. Ela pode ser assíncrona e tem 1 segundo para responder. Use até 20 chaves com valores texto, número ou booleano. Não envie dados pessoais: textos passam pela mesma máscara.

```js
document.querySelector('reportar-widget').getContext = () => ({
  plano: conta.plano,
  empresa: conta.empresaId,
  novoCheckout: flags.novoCheckout,
});
```

Se a API da plataforma devolve `X-Request-Id`, o painel mostra o último ID recebido antes do relato.

### 3. Validar com contas de teste

1. **Grupo A:** abra um relato com conta autorizada, marque algo na captura, marque "Incluir dados técnicos", confira a prévia e confirme o e-mail de recebimento.
2. **Grupo B:** confira a captura com as marcações, filtre por **Pendentes**, baixe o CSV e confira que só os pendentes vieram. Resolva com uma resposta e confira os dois envios em **E-mails ao autor**.
3. **Restrições:** confirme que uma conta sem `canReport` não vê o botão e que uma conta comum não abre a fila, a captura nem as exportações.

## Demonstração e testes

```sh
npm ci
npm test
npm run demo
```

Abra `http://127.0.0.1:4173`. Entre como cliente, clique em **Simular falha no pedido** (gera um aviso, um erro e uma requisição 500), abra um relato com dados técnicos, troque para equipe e veja as abas do diagnóstico. A caixa da demonstração recebe as mensagens em memória. O servidor aceita apenas conexões locais, usa dados fictícios e não vai no pacote.

Suíte de navegador em CI: `npx playwright install chromium` e `npm run test:browser`.

## Referências

- [Guia de integração e operação](docs/integracao.md)
- [Contrato HTTP](docs/api.md)
- [Instruções para integração assistida por IA](AGENTS.md)
- [Modelo de configuração](.env.example)

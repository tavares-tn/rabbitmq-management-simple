# RabbitMQ Management Simple

Aplicação local para visualizar filas RabbitMQ, consultar amostras de mensagens e realizar operações básicas de mover/remover mensagens por meio da RabbitMQ Management HTTP API.

O projeto é dividido em dois aplicativos:

- [frontend](frontend): interface Angular;
- [backend](backend): API NestJS que persiste perfis e integra com o RabbitMQ.

## Visão geral

```text
Navegador
  -> http://localhost:4200
  -> Frontend Angular
  -> http://localhost:3000/api
  -> Backend NestJS
  -> RabbitMQ Management HTTP API
```

O frontend não chama o RabbitMQ diretamente. O backend valida a URL configurada, envia autenticação HTTP Basic à Management API e retorna dados à interface.

## Pré-requisitos

- Node.js 24 ou superior recomendado;
- npm;
- RabbitMQ com Management Plugin habilitado;
- portas locais disponíveis: `4200` (frontend), `3000` (backend) e normalmente `15672` (RabbitMQ Management).

## Estrutura do repositório

```text
rabbitmq-management-simple/
├── package.json         # Scripts executados na raiz
├── backend/
│   ├── src/
│   ├── test/
│   ├── data/
│   ├── package.json
│   └── README.md
├── frontend/
│   ├── src/app/
│   ├── angular.json
│   ├── package.json
│   └── README.md
└── README.md
```

## Instalação

Na raiz:

```powershell
npm install
npm install --prefix backend
npm install --prefix frontend
```

As dependências podem já estar compartilhadas/instaladas; os dois comandos adicionais garantem a instalação dos projetos filho.

## Configuração do ambiente

Variáveis suportadas pelo backend:

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta da API NestJS |
| `HOST` | `127.0.0.1` | Interface de escuta da API (use `0.0.0.0` apenas com ciência do risco) |
| `FRONTEND_ORIGINS` | `http://localhost:4200,http://127.0.0.1:4200` | Origens permitidas no CORS, separadas por vírgula |
| `RMQ_DATA_DIR` | `process.cwd()/data` | Diretório do JSON de configuração |
| `RMQ_ALLOWED_MANAGEMENT_URLS` | vazio (sem restrição) | Allowlist opcional de origens da Management API, separadas por vírgula |

Sem `RMQ_ALLOWED_MANAGEMENT_URLS`, qualquer URL `http` ou `https` sem credenciais, query string ou fragmento é aceita. Com a variável definida, apenas URLs cuja origem esteja na lista são aceitas.

Exemplo de allowlist:

```powershell
$env:RMQ_ALLOWED_MANAGEMENT_URLS = "http://localhost:15672,http://127.0.0.1:15672"
```

O frontend de desenvolvimento usa `http://localhost:3000/api` (definido em `frontend/src/environments/environment.ts`). O build de produção usa `/api` (definido em `environment.production.ts`), presumindo que frontend e backend sejam servidos na mesma origem ou atrás de um proxy reverso.

## Executando o projeto

Defina as variáveis no mesmo terminal que iniciará o backend.

### Frontend e backend juntos

Na raiz:

```powershell
npm run dev
```

`npm run dev` usa `concurrently` e inicia:

- backend em `http://localhost:3000`;
- frontend em `http://localhost:4200`.

Use `Ctrl+C` para encerrar os dois processos.

### Separadamente

Backend:

```powershell
npm --prefix backend run start
```

Backend com reload:

```powershell
npm --prefix backend run start:dev
```

Frontend:

```powershell
npm --prefix frontend run start
```

Abra `http://localhost:4200`.

## Build

Na raiz:

```powershell
npm run build
```

Isso compila primeiro o backend e depois o frontend. Os artefatos ficam em `backend/dist` e `frontend/dist/frontend`, respectivamente.

# Frontend

## Tecnologias

- Angular 22;
- componentes standalone;
- TypeScript;
- `HttpClient`;
- `FormsModule`/`ngModel`;
- Angular `signal`;
- SCSS.

O frontend é composto principalmente pelo componente raiz [app.ts](frontend/src/app/app.ts), cujo template e estilos estão em [app.html](frontend/src/app/app.html) e [app.scss](frontend/src/app/app.scss).

## Interface

### Cabeçalho

Exibe:

- nome da aplicação;
- perfil/conexão ativa;
- ambiente;
- status da conexão;
- ação para trocar conexão.

Ambientes utilizados pela interface:

- Produção;
- Homologação;
- Desenvolvimento.

### Modal de conexão

O modal `Conexão RabbitMQ` possui as abas Conectar e Inserir novo.

Na aba Conectar é possível:

- selecionar um perfil;
- visualizar URL, usuário e ambiente;
- informar ou reutilizar a senha da sessão;
- testar acesso;
- conectar o perfil;
- remover o perfil.

Na aba Inserir novo é possível cadastrar:

- nome/apelido;
- usuário;
- ambiente;
- URL da Management API;
- vhost;
- senha;
- opção de exportação da senha.

Mensagens de sucesso/erro podem fechar o modal de conexão e aparecer no painel principal. O modal é fechado após operações de conectar, testar, salvar e remover perfil.

### Área de filas

A área principal contém:

- pesquisa de filas;
- atualização manual;
- polling automático;
- indicador da última atualização;
- contagem de mensagens;
- favoritos;
- fila selecionada;
- estados vazios ou de conexão indisponível.

O frontend atualiza a lista de filas periodicamente conforme a preferência `refreshIntervalSeconds` (padrão 10 segundos). A lista de mensagens é consultada sob demanda (seleção de fila, botão de atualizar e após ações de mover/remover), evitando chamadas repetidas de `/get` em filas ativas. Falhas de polling não desligam o timer: a próxima execução tenta reconectar automaticamente.

### Filas e mensagens

Ao clicar em uma fila:

- ela passa a ficar selecionada;
- a lista anterior de mensagens é limpa;
- uma consulta de mensagens é iniciada automaticamente.

Cada mensagem pode ser expandida e mostra:

- identificador visual;
- tamanho;
- payload;
- headers;
- properties.

Na mensagem expandida estão disponíveis as ações:

- mover para outra fila;
- remover da fila.

A ação mover abre um modal com um dropdown das filas disponíveis no mesmo vhost. A fila atual é excluída das opções.

## Signals e atualização de dados

O frontend usa `signal` para dados reativos:

- `queues`: lista de filas;
- `messages`: mensagens da fila selecionada;
- `selected`: fila selecionada;
- `statusValue` e `errorValue`: estados temporizados de feedback.

Após mover/remover:

1. o modal de ação é fechado;
2. filas e mensagens são atualizadas;
3. uma notificação de sucesso é exibida.

Notificações temporizadas somem após 5 segundos sem disparar atualizações adicionais.

Favoritos e grupos são escopados por perfil ativo (`profileId|vhost/fila`).

## Feedback e notificações

Mensagens de status, sucesso e erro próximas ao cabeçalho desaparecem após aproximadamente 5 segundos. Alguns feedbacks de perfil/tela podem continuar usando timers próprios.

## Requisitos de UX conhecidos

As consultas de conteúdo podem interferir em filas ativas e não representam paginação consistente. Uma consulta solicita até 50 mensagens e pode reordenar ou repetir amostras.

Mover/remover não é uma operação RabbitMQ nativa segura por token no fluxo atual. Consulte a seção de limitações do backend.

# Backend

## Tecnologias

- NestJS;
- TypeScript;
- Express;
- Fetch nativo do Node.js;
- arquivo JSON local;
- Vitest.

O backend está em [backend/src](backend/src). Os arquivos principais são:

- [main.ts](backend/src/main.ts): bootstrap;
- [app.module.ts](backend/src/app.module.ts): módulo raiz;
- [app.controller.ts](backend/src/app.controller.ts): rotas;
- [rabbitmq.service.ts](backend/src/rabbitmq.service.ts): configuração e integração RabbitMQ.

## Bootstrap

[main.ts](backend/src/main.ts):

- habilita CORS para `http://localhost:4200` e `http://127.0.0.1:4200`;
- define o prefixo global `api`;
- inicia na porta `PORT` ou `3000`.

Exemplo: `@Get('config')` é exposto como `/api/config`.

## Persistência

Por padrão, o backend grava em:

```text
<RMQ_DATA_DIR ou diretório atual>/data/rabbitmq-management-simple.json
```

O diretório pode ser alterado por `RMQ_DATA_DIR`. A escrita é atomica: grava um arquivo temporário e faz rename para o destino.

Estrutura simplificada:

```json
{
  "profiles": [],
  "activeProfileId": null,
  "excludePasswordFromExport": true,
  "categories": {},
  "favorites": [],
  "preferences": {
    "refreshIntervalSeconds": 10,
    "queueListWidth": 320
  }
}
```

Os perfis possuem `id`, `name`, `environment` e `connection`.

## Senhas

As senhas são mantidas em um `Map` em memória no serviço. Perfis persistidos são sanitizados para não manter `password` quando possível.

A senha não deve ser considerada segredo protegido apenas por esse arquivo. Uso real em ambientes compartilhados requer secrets management, controle de permissões e criptografia apropriados.

## Validação de URLs

O backend aceita URLs `http` ou `https` sem credenciais embutidas, query string ou fragmento. Se `RMQ_ALLOWED_MANAGEMENT_URLS` estiver definida, apenas as origens listadas são aceitas. O backend acrescenta os caminhos da Management API à URL configurada.

`localhost` e `127.0.0.1` são origins diferentes e devem ser listados separadamente quando ambos forem usados.

Requisições para RabbitMQ:

- usam autenticação HTTP Basic;
- bloqueiam redirecionamentos;
- têm timeout de 15 segundos;
- erros de rede são convertidos em `400 Bad Request` com mensagem de orientação.

# API Backend

Todas as rotas estão abaixo de `/api`.

## Configuração

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/health` | Healthcheck (`{ "ok": true }`) |
| `GET` | `/api/config` | Retorna configuração sanitizada |
| `PUT` | `/api/config` | Salva configuração/perfil |
| `DELETE` | `/api/config?id=<id>` | Remove perfil e senha da sessão |
| `POST` | `/api/profiles` | Cria/atualiza perfil |
| `POST` | `/api/profiles/:id/connect` | Conecta perfil ativo |
| `POST` | `/api/config/test` | Testa Management API |
| `POST` | `/api/config/import` | Importa perfis/configuração |
| `GET` | `/api/config/export?includePassword=true` | Exporta configuração (senhas incluídas somente com `includePassword=true`) |

Exemplo de perfil:

```json
{
  "name": "Homologacao",
  "environment": "homologation",
  "connection": {
    "managementUrl": "http://localhost:15672",
    "username": "guest",
    "vhost": "All"
  },
  "password": "senha",
  "excludePasswordFromExport": true
}
```

## Filas e mensagens

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/queues` | Lista filas |
| `POST` | `/api/queues/refresh` | Atualiza/lista filas |
| `POST` | `/api/queues/messages` | Consulta amostra de mensagens |
| `POST` | `/api/messages/move` | Move mensagem encontrada na amostra |
| `DELETE` | `/api/messages` | Remove mensagem encontrada na amostra (corpo com `vhost`, `name`, `payload`) |

Consulta de mensagens:

```json
{
  "vhost": "/",
  "name": "teste.notificacoes",
  "limit": 50
}
```

O limite é normalizado entre 1 e 50.

## Consultar filas

- com vhost `All`, consulta `/api/queues`;
- com vhost específico, consulta `/api/queues/<vhost>`;
- usa perfil ativo e credenciais associadas.

## Consultar mensagens

O backend chama o endpoint de get da fila com `ackmode=ack_requeue_true`, `encoding=auto` e `truncate=50000`. A consulta pode interferir em filas ativas e não representa paginação consistente.

## Mover/remover mensagens

O fluxo atual:

1. valida que o destino existe e é diferente da fila de origem (antes de consumir);
2. consume uma amostra por `ack_requeue_false`;
3. identifica o item pelo payload da amostra;
4. para mover, publica no exchange padrão com routing key igual à fila destino;
5. republica as outras mensagens da amostra na fila de origem;
6. para remover, não republica a mensagem selecionada;
7. em caso de falha, republica de volta na fila de origem as mensagens consumidas que puderem ser restauradas (best effort) para evitar perda.

Essa operação não é segura ou transacional:

- payload duplicado pode corresponder a mais de uma mensagem;
- mensagens podem ser reordenadas;
- filas concorrentes podem alterar o resultado;
- falhas intermediárias podem gerar duplicação/perda;
- não há identificação/ack segura de uma mensagem específica no fluxo atual.

# Testes e comandos

Backend:

```powershell
npm --prefix backend run test
npm --prefix backend run test:e2e
npm --prefix backend run test:cov
npm --prefix backend run lint
```

Frontend:

```powershell
npm --prefix frontend run build
npm --prefix frontend test
```

Na raiz:

```powershell
npm run dev
npm run build
```

# Erros comuns

## URL da Management API rejeitada

Defina a variável no mesmo terminal em que o backend será iniciado.

## `URL da Management API não autorizada`

Confirme que a URL configurada é válida e usa o protocolo `http` ou `https`.

## `Não foi possível acessar a Management API`

Verifique:

- RabbitMQ Management está ativo;
- porta está correta;
- URL não contém `/api`;
- usuário e senha estão corretos;
- backend tem conectividade com o host;
- CORS não está bloqueando o frontend;

## 503 ou indisponibilidade

Confirme que o backend está executando em `3000` e que o frontend aponta para `http://localhost:3000/api`.

# Segurança e operação

- não exponha este backend diretamente à internet sem autenticação própria;
- proteja o diretório de dados e credenciais;
- use HTTPS e certificados válidos em ambientes reais;
- restrinja CORS às origens necessárias;
- mantenha RabbitMQ Management Plugin protegido;
- trate mover/remover como operação destrutiva e não transacional;
- revise permissões do usuário RabbitMQ usado pela aplicação.

Documentação específica:

- [README do frontend](frontend/README.md);
- [README do backend](backend/README.md).

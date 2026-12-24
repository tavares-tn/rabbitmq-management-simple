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

Antes de iniciar o backend, defina a lista de origens autorizadas da Management API:

```powershell
$env:RMQ_ALLOWED_MANAGEMENT_URLS = "http://localhost:15672"
```

Para aceitar `localhost` e `127.0.0.1`:

```powershell
$env:RMQ_ALLOWED_MANAGEMENT_URLS = "http://localhost:15672,http://127.0.0.1:15672"
```

Variáveis suportadas pelo backend:

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta da API NestJS |
| `RMQ_ALLOWED_MANAGEMENT_URLS` | Nenhum | Origins RabbitMQ Management autorizadas, separadas por vírgula |
| `RMQ_DATA_DIR` | `process.cwd()/data` | Diretório do JSON de configuração |

`RMQ_ALLOWED_MANAGEMENT_URLS` contém origins, por exemplo `http://localhost:15672`, e não URLs completas com `/api`.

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

O frontend atualiza dados a cada 10 segundos quando conectado. O polling atualiza a lista de filas e, quando há fila selecionada, também a lista de mensagens.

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

Quando uma notificação temporizada some após 5 segundos, os dados de filas e mensagens são atualizados novamente.

Os valores são atualizados pelo polling a cada 10 segundos; os botões continuam disponíveis para atualização sob demanda.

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
    "refreshIntervalSeconds": 10
  }
}
```

Os perfis possuem `id`, `name`, `environment` e `connection`.

## Senhas

As senhas são mantidas em um `Map` em memória no serviço. Perfis persistidos são sanitizados para não manter `password` quando possível.

A senha não deve ser considerada segredo protegido apenas por esse arquivo. Uso real em ambientes compartilhados requer secrets management, controle de permissões e criptografia apropriados.

## Validação de URLs

O backend aceita somente URLs `http` ou `https`, exige `RMQ_ALLOWED_MANAGEMENT_URLS` e compara a origem da URL com as origins autorizadas.

`localhost` e `127.0.0.1` são origins diferentes e devem ser listados separadamente quando ambos forem usados.

Requisições para RabbitMQ:

- usam autenticação HTTP Basic;
- bloqueiam redirecionamentos;
- têm timeout de 15 segundos.

# API Backend

Todas as rotas estão abaixo de `/api`.

## Configuração

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/config` | Retorna configuração sanitizada |
| `PUT` | `/api/config` | Salva configuração/perfil |
| `DELETE` | `/api/config?id=<id>` | Remove perfil e senha da sessão |
| `POST` | `/api/profiles` | Cria/atualiza perfil |
| `POST` | `/api/profiles/:id/connect` | Conecta perfil ativo |
| `POST` | `/api/config/test` | Testa Management API |
| `POST` | `/api/config/import` | Importa perfis/configuração |
| `GET` | `/api/config/export` | Exporta configuração |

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
| `DELETE` | `/api/messages/:token` | Remove mensagem encontrada na amostra |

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

1. consume uma amostra por `ack_requeue_false`;
2. identifica o item pelo payload da amostra;
3. para mover, publica no exchange padrão com routing key igual à fila destino;
4. republica as outras mensagens da amostra na fila de origem;
5. para remover, não republica a mensagem selecionada.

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

## `RMQ_ALLOWED_MANAGEMENT_URLS não está configurada`

Defina a variável no mesmo terminal em que o backend será iniciado.

## `URL da Management API não autorizada`

Compare o origin da URL do perfil com `RMQ_ALLOWED_MANAGEMENT_URLS`. Inclua `localhost` e `127.0.0.1` separadamente quando necessário.

## `Não foi possível acessar a Management API`

Verifique:

- RabbitMQ Management está ativo;
- porta está correta;
- URL não contém `/api`;
- usuário e senha estão corretos;
- backend tem conectividade com o host;
- CORS não está bloqueando o frontend;

## 503 ou indisponibilidade

Além de `RMQ_ALLOWED_MANAGEMENT_URLS`, confirme que o backend está executando em `3000` e que o frontend aponta para `http://localhost:3000/api`.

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

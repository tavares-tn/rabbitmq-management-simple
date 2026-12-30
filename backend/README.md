# RabbitMQ Management Simple - Backend

Backend em NestJS responsável por armazenar perfis de conexão, validar URLs, consultar a RabbitMQ Management HTTP API e encaminhar operações sobre filas e mensagens.

O frontend padrão é servido separadamente em `http://localhost:4200`. A API deste backend fica em `http://localhost:3000/api`.

## Tecnologias

- Node.js e TypeScript
- NestJS
- Express, via `@nestjs/platform-express`
- Fetch nativo do Node.js para a RabbitMQ Management HTTP API
- Vitest para testes
- Arquivo JSON local para persistência

## Estrutura

```text
backend/
├── src/
│   ├── main.ts              # Bootstrap, CORS, prefixo global e porta
│   ├── app.module.ts        # Módulo raiz
│   ├── app.controller.ts    # Definição das rotas HTTP
│   └── rabbitmq.service.ts  # Persistência e integração com RabbitMQ
├── test/                    # Testes E2E
├── data/                    # Dados locais criados em runtime
├── package.json
└── README.md
```

## Inicialização

Na pasta `backend`:

```powershell
npm install
npm run start
```

Na raiz do repositório:

```powershell
npm run dev
```

Comandos disponíveis:

| Comando | Descrição |
|---|---|
| `npm run start` | Compila/inicia em modo Nest normal |
| `npm run start:dev` | Inicia com watch/reload |
| `npm run start:debug` | Inicia em modo debug com watch |
| `npm run build` | Gera a aplicação compilada em `dist` |
| `npm run start:prod` | Executa `dist/main` |
| `npm run lint` | Executa o lint |
| `npm run test` | Executa testes unitários |
| `npm run test:e2e` | Executa testes E2E |
| `npm run test:cov` | Executa testes com cobertura |

## Pacotes relevantes

- `@nestjs/common`, `@nestjs/core` e `@nestjs/platform-express`: framework e runtime HTTP;
- `rxjs`: suporte utilizado pelo ecossistema NestJS;
- `reflect-metadata`: necessário pelo runtime do TypeScript/Nest;
- ferramentas de desenvolvimento: Nest CLI, TypeScript, Vitest, Supertest, Oxlint e Prettier.

## Configuração

Variáveis de ambiente:

| Variável | Obrigatória | Padrão | Uso |
|---|---:|---|---|
| `PORT` | Não | `3000` | Porta HTTP da API |
| `HOST` | Não | `127.0.0.1` | Interface de escuta da API |
| `FRONTEND_ORIGINS` | Não | `http://localhost:4200,http://127.0.0.1:4200` | Origens permitidas no CORS, separadas por vírgula |
| `RMQ_DATA_DIR` | Não | `backend/data` quando iniciado pela pasta backend | Diretório usado para o arquivo de configuração |
| `RMQ_ALLOWED_MANAGEMENT_URLS` | Não | vazio | Allowlist opcional de origens da Management API, separadas por vírgula |

Exemplo com allowlist e múltiplas origens de frontend:

```powershell
$env:PORT = "3000"
$env:HOST = "127.0.0.1"
$env:FRONTEND_ORIGINS = "http://localhost:4200"
$env:RMQ_ALLOWED_MANAGEMENT_URLS = "http://localhost:15672,http://127.0.0.1:15672"
$env:RMQ_DATA_DIR = "C:\dados\rabbitmq-management-simple"
npm run start
```

A URL do perfil pode ser a raiz do RabbitMQ (`http://localhost:15672`) ou incluir `/api`; o backend normaliza a base e acrescenta os caminhos da Management API.

## Bootstrap HTTP

[main.ts](src/main.ts) executa o seguinte:

1. cria a aplicação Nest;
2. habilita CORS para as origens de `FRONTEND_ORIGINS` (padrão `http://localhost:4200,http://127.0.0.1:4200`);
3. adiciona o prefixo global `api`;
4. inicia em `HOST` (padrão `127.0.0.1`) e `PORT` (padrão `3000`).

Consequentemente, uma rota marcada com `@Get('config')` fica disponível em `/api/config`.

## Persistência

[rabbitmq.service.ts](src/rabbitmq.service.ts) persiste os dados em:

```text
$RMQ_DATA_DIR/rabbitmq-management-simple.json
```

Quando `RMQ_DATA_DIR` não é informado, o diretório é calculado a partir do diretório atual do processo (`process.cwd()/data`). Ao iniciar pela pasta `backend`, normalmente corresponde a `backend/data`.

O arquivo é escrito de forma atômica: os dados são gravados primeiro em um arquivo temporário único e depois renomeados para o arquivo final. Mutações concorrentes são serializadas e a escrita é enfileirada. Se o arquivo existir mas estiver corrompido/ilegível, a API responde erro sem sobrescrever o arquivo; a configuração padrão só é criada quando o arquivo ainda não existe.

Estrutura principal:

```json
{
  "profiles": [
    {
      "id": "rabbit-...",
      "name": "Ambiente",
      "environment": "development",
      "connection": {
        "managementUrl": "http://localhost:15672",
        "username": "guest",
        "vhost": "All"
      }
    }
  ],
  "activeProfileId": "rabbit-...",
  "excludePasswordFromExport": true,
  "categories": {},
  "favorites": [],
  "preferences": {
    "refreshIntervalSeconds": 10,
    "queueListWidth": 320
  }
}
```

Ambientes aceitos: `production`, `homologation` e `development`. O ambiente desconhecido é normalizado para `development`.

### Senhas

As senhas informadas pelo usuário são mantidas em memória no `Map` privado `passwords`.

Há tentativa de migração automática de senhas persistidas em perfis antigos: ao carregar o arquivo, senhas presentes em `profile.password` são copiadas para o `Map` e removidas do perfil persistido por meio da escrita sanitizada.

Senhas não devem ser tratadas como armazenamento seguro apenas por esse mecanismo. Recomenda-se secrets management externo e execução em ambiente controlado para uso real.

## Segurança da integração

Antes de consultar uma URL do usuário, o serviço valida:

- sintaxe da URL;
- protocolo permitido: somente `http` ou `https`;
- ausência de credenciais embutidas (`user:pass@host`), query string e fragmento;
- se `RMQ_ALLOWED_MANAGEMENT_URLS` estiver definida, pertinência da origem da URL à allowlist.

Sem a variável de allowlist, qualquer URL `http`/`https` válida (sem credenciais/query/hash) é aceita. A API escuta em `127.0.0.1` por padrão.

Todas as requisições à Management API (incluindo consulta, publicação e verificação de fila) usam autenticação HTTP Basic, bloqueiam redirecionamentos (`redirect: 'manual'`) e têm timeout de 15 segundos. Erros de rede são convertidos em `400 Bad Request` com mensagem de orientação.

Credenciais e respostas da Management API não são enviadas ao frontend pelo serviço de configuração sanitizada.

## Rotas da API

Todas as rotas abaixo estão abaixo de `/api`.

### Configuração e perfis

| Método | Rota | Corpo/query principal | Descrição |
|---|---|---|---|
| `GET` | `/api/health` | - | Healthcheck (`{ ok: true }`) |
| `GET` | `/api/config` | - | Retorna a configuração sanitizada |
| `PUT` | `/api/config` | `{ profile }` ou perfil direto | Cria/atualiza configuração/perfil |
| `DELETE` | `/api/config?id=<id>` | `id` opcional | Remove um perfil e sua senha da sessão |
| `POST` | `/api/profiles` | perfil | Cria/atualiza perfil e ativa-o |
| `POST` | `/api/profiles/:id/connect` | `{ password? }` | Testa e ativa o perfil |
| `POST` | `/api/config/test` | `{ profile, password? }` | Testa acesso sem necessariamente ativar |
| `POST` | `/api/config/import` | lista ou objeto de perfis | Importa configuração |
| `GET` | `/api/config/export` | `includePassword=true` opcional | Exporta a configuração; senhas só são incluídas com `includePassword=true` |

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

Observação: por padrão a exportação sanitiza e remove senhas. Com `includePassword=true`, as senhas disponíveis na sessão em memória são incluídas em `profiles[].password`.

### Filas e mensagens

| Método | Rota | Corpo/query principal | Descrição |
|---|---|---|---|
| `GET` | `/api/queues` | - | Lista filas |
| `POST` | `/api/queues/refresh` | - | Atualiza/lista filas |
| `POST` | `/api/queues/messages` | `{ vhost, name, limit }` | Obtém uma amostra de mensagens |
| `POST` | `/api/messages/move` | `{ vhost, name, payload, targetQueue }` | Move mensagem encontrada na amostra |
| `DELETE` | `/api/messages` | `{ vhost, name, payload }` | Remove mensagem encontrada na amostra |

Exemplo de consulta:

```json
{
  "vhost": "/",
  "name": "teste.notificacoes",
  "limit": 50
}
```

O limite de mensagens é normalizado entre 1 e 50.

## Fluxo de filas

Com um perfil ativo:

- se o vhost configurado é `All`, `/api/queues` consulta todas as filas;
- caso contrário, consulta o vhost configurado;
- a autenticação é feita com o usuário do perfil e a senha do `Map` ou de um perfil legado;
- respostas não autorizadas ou falhas da Management API são convertidas em erros HTTP da aplicação.

## Fluxo de mensagens

### Consulta

`POST /api/queues/messages` chama o endpoint RabbitMQ:

```text
/api/queues/{vhost}/{queue}/get
```

com `ackmode=ack_requeue_true`, `encoding=auto` e `truncate=50000`. Portanto, a consulta solicita uma amostra reencarada e não representa uma paginação consistente.

### Mover/remover

Mover e remover usam uma amostra baseada em `ackmode=ack_requeue_false`, limitada pelo código a até 50 mensagens. O payload da mensagem selecionada é comparado à amostra em base64; mensagens duplicadas podem não ser distinguíveis pelo payload.

- antes de consumir, o destino é validado (deve existir e ser diferente da origem);
- para mover: publica a mensagem selecionada no exchange padrão da vhost e encaminha com `routing_key` igual à fila destino;
- para remover: não publica a mensagem selecionada;
- as demais mensagens da amostra são republicadas na fila de origem;
- se a mensagem selecionada não for encontrada ou a publicação falhar, todas as mensagens consumidas são republicadas de volta na origem (best effort) para evitar perda do lote;
- chamadas públicas são feitas pelo endpoint `/api/exchanges/{vhost}/amq.default/publish`.

Como a RabbitMQ Management HTTP API não fornece uma identificação segura do item reencarregado neste fluxo, a implementação não deve ser considerada uma operação transacional ou segura para todos os cenários. A operação pode reordenar mensagens e, em falhas de rede durante o rollback, não garante exatamente uma vez.

## Comportamento de erros

O backend usa exceções NestJS:

- `400 Bad Request`: entrada inválida, URL não autorizada, protocolo inválido ou falha de rede/operacional na Management API;
- `500`: arquivo de configuração ilegível/corrompido ou falhas não mapeadas pelo Express/Nest.

Falhas de rede para a Management API são convertidas em `400 Bad Request` com mensagens que orientam verificar URL, usuário, senha e conectividade.

## Arquitetura dos arquivos

### `main.ts`

Configura o bootstrap da aplicação, CORS, prefixo global e porta.

### `app.module.ts`

Registra `AppController` e `RabbitMqService`.

### `app.controller.ts`

Traduz rotas HTTP para chamadas do serviço. Não contém integração direta com RabbitMQ.

### `rabbitmq.service.ts`

Contém:

- validação de URLs;
- persistência de perfis;
- gerenciamento de senhas em memória;
- importação/exportação e migração de configuração;
- chamadas à Management API;
- listagem de filas;
- consulta de mensagens;
- fluxo de mover/remover mensagens.

## Testes

Execute:

```powershell
npm run test
npm run test:e2e
```

A configuração E2E está em `backend/vitest.config.e2e.ts`. Durante alterações de rotas ou persistência, valide também um build:

```powershell
npm run build
npm run lint
```

## Limitações conhecidas

- não há autenticação própria de usuários da API deste backend (a API escuta em `127.0.0.1` por padrão; não exponha sem autenticação);
- CORS é configurável por `FRONTEND_ORIGINS`;
- senhas ficam em memória por sessão do backend (perdidas ao reiniciar) e o arquivo de configuração precisa ser protegido no sistema de arquivos;
- mover/remover mensagens não é transacional (há rollback best effort);
- a consulta de mensagens pode interferir em filas ativas e não oferece paginação estável;
- a integração depende que a RabbitMQ Management HTTP API esteja habilitada e acessível.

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
$env:RMQ_ALLOWED_MANAGEMENT_URLS = "http://localhost:15672"
npm run start
```

Na raiz do repositório:

```powershell
$env:RMQ_ALLOWED_MANAGEMENT_URLS = "http://localhost:15672"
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
- `@nestjs/observe`: está declarado como dependência, mas não está conectado ao bootstrap dos arquivos desta pasta;
- ferramentas de desenvolvimento: Nest CLI, TypeScript, Vitest, Supertest, Oxlint e Prettier.

Antes de configurar observabilidade de `@nestjs/observe`, confirme a API da versão instalada e integre-a explicitamente em `main.ts`/`app.module.ts`; a dependência por si só não instrumenta a aplicação.

## Configuração

Variáveis de ambiente:

| Variável | Obrigatória | Padrão | Uso |
|---|---:|---|---|
| `PORT` | Não | `3000` | Porta HTTP da API |
| `RMQ_ALLOWED_MANAGEMENT_URLS` | Sim para operações com RabbitMQ | Nenhum | Lista separada por vírgulas das origens permitidas |
| `RMQ_DATA_DIR` | Não | `backend/data` quando iniciado pela pasta backend | Diretório usado para o arquivo de configuração |

Exemplo com múltiplas origens:

```powershell
$env:PORT = "3000"
$env:RMQ_ALLOWED_MANAGEMENT_URLS = "http://localhost:15672,http://127.0.0.1:15672"
$env:RMQ_DATA_DIR = "C:\dados\rabbitmq-management-simple"
npm run start
```

`RMQ_ALLOWED_MANAGEMENT_URLS` usa a origem, não o caminho completo. Por exemplo, `http://localhost:15672/api` não deve ser usado na lista. O código compara o valor de `url.origin` da URL do perfil com os origins configurados.

## Bootstrap HTTP

[main.ts](src/main.ts) executa o seguinte:

1. cria a aplicação Nest;
2. habilita CORS para `http://localhost:4200` e `http://127.0.0.1:4200`;
3. adiciona o prefixo global `api`;
4. inicia na variável `PORT` ou na porta `3000`.

Consequentemente, uma rota marcada com `@Get('config')` fica disponível em `/api/config`.

O CORS está restrito às duas URLs do frontend informadas no código. Outros origins devem ser adicionados explicitamente em [main.ts](src/main.ts).

## Persistência

[rabbitmq.service.ts](src/rabbitmq.service.ts) persiste os dados em:

```text
$RMQ_DATA_DIR/rabbitmq-management-simple.json
```

Quando `RMQ_DATA_DIR` não é informado, o diretório é calculado a partir do diretório atual do processo (`process.cwd()/data`). Ao iniciar pela pasta `backend`, normalmente corresponde a `backend/data`.

O arquivo é escrito de forma atomica: os dados são gravados primeiro em um arquivo temporário e depois renomeados para o arquivo final.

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
    "refreshIntervalSeconds": 10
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
- presença de `RMQ_ALLOWED_MANAGEMENT_URLS`;
- igualdade da origem da URL do perfil com uma origem permitida.

Exemplos com origens diferentes: `http://localhost:15672` e `http://127.0.0.1:15672` não são equivalentes. Para aceitar ambos, liste os dois valores em `RMQ_ALLOWED_MANAGEMENT_URLS`.

As requisições à Management API usam autenticação HTTP Basic e bloqueiam respostas de redirecionamento. O timeout é de 15 segundos.

Credenciais e respostas da Management API não são enviadas ao frontend pelo serviço de configuração sanitizada.

## Rotas da API

Todas as rotas abaixo estão abaixo de `/api`.

### Configuração e perfis

| Método | Rota | Corpo/query principal | Descrição |
|---|---|---|---|
| `GET` | `/api/config` | - | Retorna a configuração sanitizada |
| `PUT` | `/api/config` | `{ profile }` ou perfil direto | Cria/atualiza configuração/perfil |
| `DELETE` | `/api/config?id=<id>` | `id` opcional | Remove um perfil e sua senha da sessão |
| `POST` | `/api/profiles` | perfil | Cria/atualiza perfil e ativa-o |
| `POST` | `/api/profiles/:id/connect` | `{ password? }` | Testa e ativa o perfil |
| `POST` | `/api/config/test` | `{ profile, password? }` | Testa acesso sem necessariamente ativar |
| `POST` | `/api/config/import` | lista ou objeto de perfis | Importa configuração |
| `GET` | `/api/config/export` | `includePassword=true` opcional | Exporta a configuração |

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

Observação: `exportConfig` atualmente sanitiza a configuração e remove senhas persistidas dos perfis, independentemente de `includePassword=true`.

### Filas e mensagens

| Método | Rota | Corpo/query principal | Descrição |
|---|---|---|---|
| `GET` | `/api/queues` | - | Lista filas |
| `POST` | `/api/queues/refresh` | - | Atualiza/lista filas |
| `POST` | `/api/queues/messages` | `{ vhost, name, limit }` | Obtém uma amostra de mensagens |
| `POST` | `/api/messages/move` | `{ vhost, name, payload, targetQueue }` | Move mensagem encontrada na amostra |
| `DELETE` | `/api/messages/:token` | `{ vhost, name, payload }` | Remove mensagem encontrada na amostra |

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

- para mover: publica a mensagem selecionada no exchange padrão da vhost e encaminha com `routing_key` igual à fila destino;
- para remover: não publica a mensagem selecionada;
- as demais mensagens da amostra são republicadas na fila de origem;
- chamadas públicas são feitas pelo endpoint `/api/exchanges/{vhost}/amq.default/publish`.

Como a RabbitMQ Management HTTP API não fornece uma identificação segura do item reencarregado neste fluxo, a implementação não deve ser considerada uma operação transacional ou segura para todos os cenários. A operação pode reordenar mensagens, repetir ou perder mensagens da amostra em filas concorrentes e não garante exatamente uma vez.

## Comportamento de erros

O backend usa exceções NestJS:

- `400 Bad Request`: entrada inválida, URL não autorizada, protocolo inválido ou falha operacional informada;
- `503 Service Unavailable`: `RMQ_ALLOWED_MANAGEMENT_URLS` não configurada;
- `500`/outros: falhas não mapeadas pelo Express/Nest.

Falhas de rede para a Management API geralmente são convertidas em `400 Bad Request` com mensagens que orientam verificar URL, usuário, senha e conectividade.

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

- não há autenticação própria de usuários da API deste backend;
- CORS está limitado às origens escritas em `main.ts`;
- senhas podem ficar em memória e o armazenamento persistido precisa ser protegido no sistema de arquivos;
- mover/remover mensagens não é transacional;
- a consulta de mensagens pode interferir em filas ativas e não oferece paginação estável;
- `exportConfig` não retorna senhas persistidas atualmente;
- a integração depende que a RabbitMQ Management HTTP API esteja habilitada e acessível.

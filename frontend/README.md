# rabbitmq-management-simple - Frontend

Frontend Angular da aplicação `rabbitmq-management-simple`, responsável pela interface local de configuração de conexões RabbitMQ, gerenciamento visual de filas e inspeção manual de mensagens.

## Pré-requisitos

- Node.js 24 ou superior.
- npm.
- Backend disponível em `http://localhost:3000/api`.
- RabbitMQ Management Plugin acessível pela URL configurada na interface.

## Instalação e execução

Na pasta do frontend:

```powershell
npm install
npm start
```

A aplicação será iniciada pelo Angular CLI em `http://localhost:4200`.

Para executar frontend e backend juntos, na raiz do repositório:

```powershell
npm run dev
```

## Build

```powershell
npm run build
```

Os artefatos de produção são gerados em `dist/frontend`.

## Tecnologias utilizadas

- Angular 22.
- Componentes standalone.
- TypeScript.
- Reactive data/signal API do Angular.
- Formularios com `ngModel`.
- `HttpClient`.
- SCSS e CSS centralizado.

## Estrutura relevante

```text
frontend/
|-- src/
|   |-- app/
|   |   |-- app.ts       # Componente raiz e regras de interação da interface
|   |   |-- app.html     # Estrutura de cabeçalho, modais, filas e mensagens
|   |   |-- app.scss     # Estilos do componente raiz
|   |   |-- app.config.ts
|   |   `-- app.routes.ts
|   |-- styles.scss      # Estilos globais
|   |-- _variables.scss  # Variáveis compartilhadas de cores
|   `-- index.html
|-- angular.json
`-- package.json
```

O frontend atual utiliza o componente raiz `App` como principal componente da aplicação. Os modais de conexão e desenvolvedor são renderizados dentro dele, em vez de componentes separados.

# Componentes e áreas da interface

## `App` — componente raiz

Arquivo: `src/app/app.ts`

O componente `App` é responsável pela composição da aplicação e pelas integrações HTTP com o backend.

Principais responsabilidades:

- carregar a configuração;
- manter perfis de conexão;
- testar e conectar perfis;
- consultar filas e contadores;
- pesquisar filas;
- favoritar filas;
- carregar mensagens sob demanda;
- controlar modais;
- controlar polling;
- gerenciar estados de loading, sucesso e erro;
- controlar foco e teclado dos modais.

### Dados principais

- `config`: configuração recebida do backend, incluindo perfis, perfil ativo e preferências.
- `selectedProfileId`: perfil escolhido na aba Conectar.
- `profileDraft`: dados utilizados no formulário de novo perfil.
- `password`: senha digitada na sessão.
- `queues`: lista de filas recebida do backend.
- `messages`: mensagens da fila selecionada.
- `selected`: fila atualmente selecionada.
- `search`: texto usado na pesquisa de filas.
- `connectionStatus`: `connected`, `connecting` ou `disconnected`.

## Cabeçalho

Arquivo: `src/app/app.html`

O cabeçalho apresenta:

- nome do frontend;
- conexão ativa;
- alias/nome do perfil;
- ambiente ativo;
- status visual da conexão;
- botão `Trocar conexão`.

Ambientes suportados:

- `production`: Produção;
- `homologation`: Homologação;
- `development`: Desenvolvimento.

O cabeçalho usa status visual por cor e texto para reduzir o risco de operar no ambiente incorreto.

## Modal de conexões

O botão `Trocar conexão` abre o modal `Conexão RabbitMQ`.

O modal possui duas abas:

### Aba Conectar

- lista os perfis configurados em um dropdown;
- permite selecionar o RabbitMQ ativo;
- mostra o resumo da conexão;
- desabilita o ambiente, pois ele pertence ao perfil salvo;
- permite informar senha quando ela não está armazenada no JSON;
- preenche e desabilita a senha quando ela já está presente no perfil;
- permite testar acesso, conectar ou remover o perfil.

Comportamento de senha:

- se o perfil tiver senha no JSON, ela é carregada no campo;
- se não tiver senha no JSON, o campo fica disponível para digitação;
- a senha digitada é mantida na sessão/backend conforme o fluxo configurado;
- o backend não deve depender da senha no JSON quando a opção de exclusão está marcada.

### Aba Inserir novo

Campos obrigatórios:

- nome da conexão;
- usuário;
- ambiente;
- URL;
- Vhost opcional (padrão `All`; não é virtual host real);
- senha.

Também contém:

- opção para mostrar ou ocultar senha;
- opção `A senha permanece apenas na sessão do backend e não é incluída no JSON exportado`;
- checkbox marcado por padrão;
- botão `Testar acesso`;
- botão `Salvar novo perfil`;
- feedback de loading durante salvar/testar;
- toast de sucesso por aproximadamente 3 segundos.

Se o checkbox estiver marcado, a senha não deve ser incluída na exportação. Se estiver desmarcado, a senha pode ser incluída no JSON exportado/armazenamento permitido pelo fluxo atual.

## Importação e exportação

O modal permite:

- exportar a configuração JSON;
- importar um arquivo JSON.

A interface envia a opção de exportação para o backend através de `includePassword`. Quando a senha é excluída, o perfil exportado não inclui `password`. Quando incluída, o JSON pode conter a senha por perfil.

O JSON pode representar múltiplos perfis em `profiles`, além de:

- `activeProfileId`;
- `excludePasswordFromExport`;
- categorias;
- favoritos;
- preferências.

O formato deve ser validado pelo backend antes de substituir a configuração vigente.

## Modais e acessibilidade

O frontend implementa os modais sem depender de Material Dialog.

O modal de conexão:

- fecha pelo botão X;
- fecha com ESC;
- fecha ao clicar no backdrop;
- mantém foco acessível;
- controla tabulação com foco inicial no primeiro elemento disponível;
- impede retorno da navegação além dos limites do modal;
- restaura o foco ao elemento anterior ao fechar.

O modal não fecha automaticamente enquanto uma operação estiver marcada como em andamento.

O modal do desenvolvedor:

- abre pelo link `Tavares` no rodapé;
- fecha por X, ESC ou backdrop;
- mantém navegação por teclado;
- restaura o foco ao botão do rodapé;
- abre LinkedIn e GitHub em nova aba com `noopener noreferrer`.

## Área de filas

A área principal possui uma lista lateral de filas e um painel de detalhes.

### Lista lateral

- pesquisa por nome ou vhost;
- atualização manual;
- polling automático somente enquanto conectado;
- indicador `Última atualização: HH:mm:ss`;
- contador por fila;
- favoritos;
- destaque da fila selecionada;
- estados vazios diferenciados.

Estados vazios tratados pela interface:

- nenhuma conexão configurada;
- conexão indisponível;
- nenhuma fila encontrada;
- nenhum resultado da pesquisa.

O botão Atualizar fica desabilitado sem conexão ativa. O polling também é iniciado apenas após conexão bem-sucedida e interrompido ao desconectar/remover perfil.

### Filas

Cada item contém:

- nome;
- Vhost opcional (`All` por padrão);
- indicador de favorito;
- quantidade de mensagens.

Ao selecionar uma fila, o painel principal exibe o nome e o vhost selecionados.

## Mensagens

A consulta de mensagens é acionada pelo usuário:

- `Atualizar mensagens`;
- `Carregar mais 50 (nova amostra)`.

As mensagens são apresentadas em componentes `details/summary`. Para cada mensagem são exibidos:

- identificador ou número visual;
- tamanho do payload;
- payload;
- headers;
- propriedades.

A interface mantém o aviso de que a consulta pode interferir em filas ativas e não representa paginação estável.

## Favoritos e metadados

Os favoritos são alternados pelo ícone de estrela da fila e enviados ao backend para persistência.

A interface também mantém categorias e preferências no objeto de configuração recebido do backend. Alterações relacionadas à configuração são enviadas pelos endpoints existentes.

# Estados de operação

## Loading

- Atualização de filas: botão `Atualizando...`.
- Atualização de mensagens: botão `Carregando...`.
- Teste de conexão: botão `Testando...`.
- Conexão: botão `Conectando...`.
- Salvamento: spinner no botão `Salvando...`.

Botões em andamento devem permanecer desabilitados para impedir múltiplos envios.

## Sucesso

- notificações verdes;
- toast fixo de sucesso por cerca de 3 segundos após salvar.

## Erro

- notificações vermelhas;
- mensagens enviadas pelo backend são exibidas sem incluir credenciais.

## Informação

- estados iniciais ou orientações de configuração são apresentados em azul claro.

## Aviso

- avisos operacionais, como riscos de consulta de mensagens em filas ativas, usam amarelo.

# Integração com o backend

A URL base é definida em `App.api`:

```text
http://localhost:3000/api
```

Endpoints consumidos pela interface:

- `GET /config`;
- `PUT /config`;
- `DELETE /config?id=<id>`;
- `POST /profiles`;
- `POST /profiles/:id/connect`;
- `POST /config/test`;
- `POST /config/import`;
- `GET /config/export`;
- `GET /queues`;
- `POST /queues/messages`.

O frontend não deve adicionar credenciais à configuração exportada por padrão. A escolha fica controlada pela opção `excludePasswordFromExport`.

# Estilos

- `src/styles.scss`: estilos globais e regras de foco.
- `src/_variables.scss`: paleta compartilhada.
- `src/app/app.scss`: estilos do componente raiz.

Paleta principal:

- cabeçalho: `#17212B`;
- laranja: `#FF6600`;
- fundo secundário: `#F8FAFC`;
- texto principal: `#1F2937`;
- texto secundário: `#64748B`;
- bordas: `#E2E8F0`;
- selecionado: `#FFF3E8`;
- sucesso: `#16A34A`;
- erro: `#DC2626`;
- aviso: `#F59E0B`.

# Comandos úteis

```powershell
npm start       # inicia o servidor Angular
npm run build   # compila o frontend
npm test        # executa testes, quando configurados
```

## Backend esperado

O frontend pressupõe o backend NestJS em execução em `http://localhost:3000`. Sem backend, a tela exibirá indisponibilidade e operações de fila/conexão não poderão ser concluídas.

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

- marca `RabbitMQ Management Simple` com ícone;
- bloco de conexão ativa;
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
- opção `Não incluir senhas no JSON exportado`;
- checkbox marcado por padrão;
- botão `Testar acesso`;
- botão `Salvar novo perfil`;
- feedback de loading durante salvar/testar;
- toast de sucesso por aproximadamente 5 segundos.

Se o checkbox estiver marcado, a exportação não inclui senhas. Se for desmarcado, o frontend envia `includePassword=true` para `/api/config/export` e as senhas disponíveis na sessão do backend são incluídas no JSON exportado.

## Importação e exportação

O modal permite:

- exportar a configuração JSON;
- importar um arquivo JSON.

A interface envia a opção de exportação para o backend através de `includePassword`. Quando a senha é excluída, o perfil exportado não inclui `password`. Quando incluída, o JSON contém `password` por perfil para as senhas presentes na sessão em memória do backend.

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

O modal de ação de mensagem (mover/remover) também fecha com ESC, prende o foco dentro do modal, recebe foco inicial no campo/botão principal e restaura o foco ao fechar.

## Área de filas

A área principal possui uma lista lateral de filas e um painel de detalhes.

### Lista lateral

- pesquisa por nome ou vhost;
- atualização manual;
- polling automático da lista de filas no intervalo de `preferences.refreshIntervalSeconds` (padrão 10s, entre 5s e 300s);
- indicador `Última atualização: HH:mm:ss`;
- contador por fila;
- grupos com contador de filas e botão `×` no cabeçalho da seção para excluir o grupo;
- favoritos escopados por perfil ativo;
- destaque da fila selecionada;
- nomes longos truncados com reticências e tooltip com o nome completo e o vhost ao passar o mouse ou focar pelo teclado;
- largura da lista redimensionável por arrasto na divisória, teclado (setas/Home/End) ou duplo clique para restaurar o padrão; valor salvo em `preferences.queueListWidth` (220px a 640px);
- estados vazios diferenciados.

Estados vazios tratados pela interface:

- nenhuma conexão configurada;
- conexão indisponível;
- nenhuma fila encontrada;
- nenhum resultado da pesquisa.

O botão Atualizar fica desabilitado apenas sem perfil ativo ou enquanto uma atualização está em andamento. Falhas de polling não param o timer: a próxima execução tenta reconectar e atualiza o status. O polling é interrompido ao remover o perfil ou ao salvar um novo perfil (que passa a aguardar conexão explícita).

A lista de filas rola internamente na coluna lateral; a página não rola junto com ela (o shell fica limitado à altura da viewport; no layout mobile a página volta a rolar com a lista limitada a 320px).

### Filas

Cada item contém:

- nome;
- Vhost opcional (`All` por padrão);
- indicador de favorito;
- quantidade de mensagens.

Ao selecionar uma fila, o painel principal exibe:

- breadcrumb `Filas > grupo > fila` (ou `Sem grupo`);
- ícone, nome e vhost da fila;
- horário da última atualização;
- seletor para atribuir a fila a um grupo;
- botão `Atualizar mensagens`;
- cards de métricas com `Mensagens prontas` (`messages_ready`), `Não confirmadas` (`messages_unacknowledged`) e `Consumidores` (`consumers`).

## Mensagens

A consulta de mensagens é acionada pelo usuário (ou pela seleção de uma fila e após ações de mover/remover); o polling periódico atualiza somente a lista de filas, evitando chamadas repetidas de `/get` em filas ativas:

- `Atualizar mensagens`;
- `Carregar mais 50 (nova amostra)`.

As mensagens são apresentadas em cartões `details/summary` com resumo de amostra (`Exibindo X de Y · amostra`). Para cada mensagem são exibidos:

- cabeçalho com identificador ou número visual, tipo (`JSON` ou `TEXTO`), tamanho do payload e ações de mover/remover sem alternar o `details`;
- payload em bloco de código com JSON formatado e destaque de sintaxe;
- headers e propriedades em chips;
- botão `Copiar payload`, com feedback por toast.

A interface mantém o aviso de que a consulta pode interferir em filas ativas e não representa paginação estável.

## Favoritos e metadados

Os favoritos são alternados pelo botão de estrela da fila (acessível por teclado, com `aria-label` e `aria-pressed`) e enviados ao backend para persistência. A chave do favorito é escopada por perfil ativo (`profileId|vhost/fila`), assim como as categorias.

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
- toast fixo de sucesso por cerca de 5 segundos após salvar.

## Erro

- notificações vermelhas;
- mensagens enviadas pelo backend são exibidas sem incluir credenciais.

## Informação

- estados iniciais ou orientações de configuração são apresentados em azul claro.

## Aviso

- avisos operacionais, como riscos de consulta de mensagens em filas ativas, usam amarelo.

# Integração com o backend

A URL base vem de `src/environments/environment.ts`:

```text
http://localhost:3000/api   # desenvolvimento
/api                        # produção (environment.production.ts via fileReplacements)
```

Endpoints consumidos pela interface:

- `GET /config`;
- `PUT /config`;
- `DELETE /config?id=<id>`;
- `POST /profiles`;
- `POST /profiles/:id/connect`;
- `POST /config/test`;
- `POST /config/import`;
- `GET /config/export?includePassword=<bool>`;
- `GET /queues`;
- `POST /queues/messages`;
- `POST /messages/move`;
- `DELETE /messages`.

O frontend não deve adicionar credenciais à configuração exportada por padrão. A escolha fica controlada pela opção `excludePasswordFromExport`.

# Estilos

- `src/styles.scss`: estilos globais, regras de foco, modais, notificações, rodapé e utilitários.
- `src/_variables.scss`: paleta compartilhada.
- `src/app/app.scss`: estilos do componente raiz (cabeçalho, lista de filas, área principal e cartões de mensagens).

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

Em desenvolvimento o frontend pressupõe o backend NestJS em execução em `http://localhost:3000` (ou no proxy reverso que sirva `/api` no build de produção). Sem backend, a tela exibirá indisponibilidade e operações de fila/conexão não poderão ser concluídas.

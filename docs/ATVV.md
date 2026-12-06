# ATIVIDADE PRÁTICA ATVV – observabilidade e evolução autônoma do cinebridge

Base: a ATVIV (cinebridge em containers). As exigências das ATVs anteriores continuam valendo, e os testes antigos não tiveram as expectativas alteradas.

## Exigência → arquivo → teste

| Exigência | Onde está | Teste ou prova |
|---|---|---|
| Métricas com `prom-client` em `GET /metrics` nos 5 serviços, com um `Registry` injetado por serviço | `src/observabilidade/adaptadores/MetricasPrometheus.ts` (`new Registry()` em `src/composicao/observabilidade.ts`), `src/observabilidade/InstrumentacaoHttp.ts` | `tests/unit/observabilidade/metricasPrometheus.test.ts`, `tests/integration/observabilidade.integration.test.ts`; job `docker` do CI |
| Requisições, duração por rota, erros, payload, CPU e memória | `InstrumentacaoHttp` (`cinebridge_http_*`) e métricas padrão com o rótulo `servico` | `tests/unit/observabilidade/negocio.test.ts` (404, 500, payload), teste de integração |
| Métricas de domínio: profissionais e especialidades; projetos ativos por gênero | `src/profissionais/MetricasDeProfissionais.ts`, `src/projetos/MetricasDeProjetos.ts`, `src/repositories/PrismaContagemDe*.ts`, `src/observabilidade/AtualizadorPeriodico.ts` | `tests/unit/observabilidade/atualizadores.test.ts` |
| api: tempo por algoritmo (`MetricasDecorator`), recomendações, convites, formação de equipe, cache, score por estratégia, receita potencial | `src/strategies/decoradores/MetricasDecorator.ts`, `CacheDecorator` (`registrarConsulta`), `src/events/observadores/MetricasDeNegocioObservador.ts`, `src/composicao/instrumentosDaApi.ts` | `tests/unit/observabilidade/decoradores.test.ts` (ranking inalterado), `negocio.test.ts` |
| notificações: entregas por canal e resultado | `src/notificacoes/ObservadorMedido.ts` | `negocio.test.ts`, teste de integração |
| Estado da configuração dinâmica | `src/configuracao-dinamica/MetricasDaConfiguracao.ts` (`cinebridge_config_*`) | `tests/unit/configuracao-dinamica/configuracaoDinamica.test.ts` |
| Logs JSON com `pino` (também usado como logger do Fastify), com `timestamp`, `nivel`, `servico`, `correlacaoId`, `traceId`, `spanId` e `mensagem` | `src/observabilidade/adaptadores/criarLoggerPino.ts`, `src/observabilidade/criarFastify.ts` (`loggerInstance`) | `tests/unit/observabilidade/logger.test.ts`, teste de integração |
| `x-correlation-id` lido do pedido (ou gerado), devolvido na resposta e repassado no RabbitMQ | `src/observabilidade/Correlacao.ts`, `CorrelacaoAssincrona.ts`, `InstrumentacaoHttp`, `src/mensageria/BarramentoObservavel.ts` | teste de integração (mesmo `correlacaoId` nos 4 serviços) |
| Traços OpenTelemetry por requisição HTTP, mensagem, RPC e estratégia; `traceparent` em HTTP e RabbitMQ; um trace atravessando os 4 serviços | porta `src/observabilidade/Rastreador.ts`, `adaptadores/RastreadorOpenTelemetry.ts`, `BarramentoObservavel`, `RastreioDecorator`; cabeçalhos em `BarramentoAmqp` e `BarramentoEmMemoria` | `tests/unit/observabilidade/rastreador.test.ts`, teste de integração (um `traceId` com spans dos 4 serviços), `BarramentoAmqp.test.ts` (cabeçalhos) |
| Exportação OTLP/HTTP que não atrapalha se o Jaeger estiver fora; amostragem ajustável em execução | `src/composicao/observabilidade.ts` (`BatchSpanProcessor`), `AmostradorAjustavel.ts` | `logger.test.ts` (endpoint inacessível), `rastreador.test.ts` |
| `/health` igual ao da ATV4 | `src/saude/` | teste de integração (corpo e status iguais) |
| Prometheus, Grafana, Loki e Jaeger com volumes e na rede `cinebridge-net`; coleta de logs | `docker-compose.yml`, `observabilidade/` | job `docker` do CI; prova |
| 3 dashboards com os nomes exatos | `observabilidade/grafana/dashboards/*.json` ("Saúde Operacional", "Inteligência de Negócio", "Evolução Dinâmica"), provisionados | prova (consultas dos painéis com dados) |
| Microsserviço `cinebridge-governanca` (porta 3004, `/health` e `/metrics`, sem banco) | `src/governanca/`, `src/composicao/comporGovernanca.ts`, `src/entradas/governanca.ts`, `servicos/governanca/` | `tests/unit/governanca/*`, `tests/integration/governanca.integration.test.ts` |
| Configuração dinâmica na API, sem singleton, aplicada por mensagens validadas | `src/configuracao-dinamica/`, `CatalogoComEstrategiaForcada`, `CacheDecorator` com `ParametrosDoCache`, `CompressaoDecorator` com nível | `configuracaoDinamica.test.ts`, teste de integração da governança (mensagem inválida descartada) |
| Estado desejado num fanout com fila exclusiva por instância, republicado a cada ciclo | `src/domain/ports/BarramentoDeDifusao.ts`, `BarramentoAmqp.publicarDifusao/assinarDifusao`, `CANAIS_DE_GOVERNANCA` em `src/mensageria/filas.ts` | `BarramentoAmqp.test.ts` (fanout), teste de integração (réplica que sobe depois converge) |
| As 4 ações autônomas (Strategy `RegraDeGovernanca`) com auditoria | `src/governanca/regras/*`, `AuditoriaDeGovernanca.ts` | `tests/unit/governanca/regras.test.ts`; prova com limites reduzidos |
| Réplicas pela API do Docker (`node:http` com `socketPath`), só com o rótulo `cinebridge.escalavel=true`, com teto e cooldown | `src/governanca/adaptadores/ControladorDeContainersDocker.ts`, `RegraDeReplicas.ts` | `tests/unit/governanca/adaptadores.test.ts` (servidor `node:http` falso) |
| Compatibilidade com Windows e Ubuntu | scripts em Node, `.gitattributes`, imagens Linux | CI (`ubuntu-24.04` e `windows-latest`) e prova no Windows 11 |

## Decisões

### Decisões do autor

- **Imagem e instalação:** `node:24-alpine` e `npm ci`, como na ATV4.
- **Coleta de logs:** o Grafana Alloy lê o socket do Docker. Não usei o plugin `loki-docker-driver`, que exige instalação no host e quebra o `docker compose up` onde não estiver instalado; o Promtail está descontinuado.
- **CPU e memória por container:** vêm das métricas padrão do `prom-client` (há um processo por container), sem cAdvisor.
- **Retorno da estratégia:** a estratégia forçada volta à original quando a latência fica abaixo de 50% do limite pela mesma janela. Isso evita degradação permanente.

### Decisões de design

- **Portas:** a lógica depende das portas `Metricas`, `Rastreador`, `Correlacao`, `LoggerDeServico`, `BarramentoDeMensagens`, `BarramentoDeDifusao`, `FonteDeMetricas`, `ControladorDeContainers` e `PublicadorDeConfiguracao`. Só os adaptadores importam `prom-client`, `pino` e `@opentelemetry/*`.
- **Sem estado global:**
  - o OpenTelemetry não é registrado globalmente; cada serviço cria o próprio provedor na raiz de composição;
  - o contexto de traço e o `correlacaoId` vivem em `AsyncLocalStorage` próprios, injetados.
- **Dependências:**
  - OpenTelemetry na linha 2.x (`api` 1.9.1, `sdk-trace-base` 2.12.1, `core` 2.12.1, `resources` 2.12.1, `exporter-trace-otlp-http` 0.223.2, `semantic-conventions` 1.45.0). A linha 3.x exige o pacote `@opentelemetry/sdk-trace`, que não está entre os permitidos.
  - O `sdk-trace-node` não foi necessário.
- **Latência do "recomendador principal":** a regra 1 usa o p95 de `POST /projetos/recomendar` em 1 minuto. Sem tráfego, o valor conta como 0.
- **CPU:** é `rate(process_cpu_seconds_total[1m])`, a fração de um núcleo por container, com média por serviço.
- **Estado desejado parcial:** um campo ausente significa "valor original do serviço" (o do `.env`). Assim, reverter é apenas remover o campo, e reaplicar o mesmo estado não muda nada.
- **Mensagem de governança inválida:** gera `ErroValidacao`, e o barramento faz `nack` sem reenfileirar e registra o log. O serviço continua de pé.
- **Nível de compressão** (`CompressaoDecorator`):
  - 0: passa direto;
  - 1: remove os detalhes; é o padrão e o comportamento anterior;
  - 2: também arredonda o score para 2 casas.
- **Réplicas:**
  - carregam só os rótulos `cinebridge.*` e o rótulo de projeto do Compose, não os de serviço. Assim, `docker compose up` não as trata como excedentes e não as apaga.
  - a governança remove as réplicas ao encerrar, então `docker compose down` libera a rede sem sobras.
  - no gráfico de réplicas, o rótulo é `servico_alvo`, porque `servico` identifica quem exporta a métrica.
- **Janelas e cooldown** aceitam 0, para a demonstração com limites reduzidos.
- **Limite de volume:** `GOVERNANCA_VOLUME_MAX_MB` tem padrão de 5120. O enunciado não fixa um valor, e o badger do Jaeger pré-aloca arquivos de valores, então o volume já nasce com cerca de 2,3 GB de tamanho aparente (que é o que o `/system/df` mede). Com 2048, a regra disparava logo na subida.
- **Desempenho da carga (100 requisições simultâneas, 10.000 profissionais):**
  - A primeira medição deu p95 de 2132 ms, com 100 respostas 201 e sem fallback.
  - Com o perfil de CPU de uma api local (`--cpu-prof`), a instrumentação mostrou custo desprezível: OpenTelemetry com cerca de 49 ms de CPU em 200 requisições; prom-client e pino fora do topo. O A/B em memória deu o mesmo resultado.
  - A ATV4 original (`cd191c8`), medida na mesma máquina e no mesmo dia, deu p95 de 3286 a 3627 ms.
  - O gargalo era o amqplib, que serializa as operações síncronas de um canal: cada RPC faz `assertQueue`, `consume` e `cancel` da sua fila exclusiva de resposta, e todas passavam pelo único canal da api.
  - Correção: `BarramentoAmqp` ganhou a opção `canaisDeConsulta` (padrão 0, que mantém o comportamento anterior; a api usa 8). As consultas RPC se distribuem pelos canais, e cada uma mantém a fila exclusiva de resposta e o `correlationId`, como exigia a ATVIV.
  - Medição oficial depois da correção: **p95 de 1481 ms** (p50 1328, máximo 1489), 100 respostas 201, todas com `REPOSITORIO`, nenhuma parcial. A carga foi disparada 6 s depois de uma recarga do catálogo (a cada 30 s), para não coincidir com ela.
- **Amostragem inicial de 0,2:** é o valor de `OTEL_TRACES_SAMPLER_ARG` nos `.env.example`, aplicado durante a investigação e mantido na medição oficial. A decisão é tomada na entrada, e os outros serviços seguem a decisão do pai, então os traços amostrados continuam completos. Sem a variável, o código usa 1.
- **Logs de requisição:** o log automático do Fastify ("incoming request" e "request completed") foi desligado quando há logger injetado. No lugar dele, há uma única linha "requisição concluída" por requisição de negócio, com `correlacaoId`, `traceId` e `spanId`. `/health` e `/metrics` não geram log, para não inundar o Loki com as coletas.
- **Volume do Jaeger:** fica em `/tmp`, que tem permissão 1777 e é copiada para o volume na criação. Assim o badger persiste sem rodar como root.
- **Healthchecks:** Loki e Alloy não têm healthcheck, porque as imagens não têm shell nem cliente HTTP. Quem depende deles usa `depends_on: service_started`. Prometheus (`wget`), Jaeger (`wget` em `:13133/status`), Grafana (`curl`) e os 5 serviços (`curl`) têm healthcheck e `service_healthy`.
- **RabbitMQ:** as métricas vêm do plugin `rabbitmq_prometheus`, que já vem habilitado na imagem. A coleta usa `/metrics/per-object` para ter as filas individualmente.

## Diferenças do enunciado e do roteiro

- **Jaeger:** a imagem `jaegertracing/all-in-one` (v1) está descontinuada, então foi usada a `jaegertracing/jaeger:2.20.0` (v2), com OTLP e armazenamento badger persistente. A 2.20.0 é a versão mais nova que ainda atende a API HTTP `/api/services` e `/api/traces`, usada pelo datasource Jaeger do Grafana 13.3.2. A partir da 2.21, só existe a `/api/v3`, e o datasource falha com 404.
- **`.dockerignore`:** `servicos/governanca/` não tem um próprio. Os outros serviços usam o `.dockerignore` da raiz, porque o contexto de build é a raiz, e a governança segue o mesmo padrão.
- **Imagens das ATVs anteriores:** `postgres:15-alpine` e `rabbitmq:3-management-alpine` ficaram como estavam na ATVIV. As imagens novas do stack têm tags exatas.
- **Réplicas da API:** não recebem tráfego HTTP externo, porque não há balanceador (fora do escopo). Elas aplicam o estado desejado e são monitoradas.

## Checagem de anti-padrões

- **Tipagem:** TypeScript strict, sem `any`, sem `as` de tipo e sem `@ts-ignore` no código de `src/`.
- **Sem `console.log`.** O único `console.error` é o que já existia na leitura da configuração, antes de o logger existir.
- **Sem `instanceof` por tipo de negócio.** O único `instanceof` novo é `instanceof Error`, no adaptador de span.
- **Sem singleton nem estado global:** o `Registry`, o rastreador, a correlação e a `ConfiguracaoDinamica` são criados na raiz de composição de cada serviço.
- **Comentários:** nenhum em código, configuração e JSON, exceto `// submarino` nos 10 arquivos que já o tinham.

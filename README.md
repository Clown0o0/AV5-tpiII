# cinebridge

[![CI](https://github.com/Clown0o0/AV5-tpiII/actions/workflows/ci.yml/badge.svg)](https://github.com/Clown0o0/AV5-tpiII/actions/workflows/ci.yml)
![Docker](https://img.shields.io/badge/Docker-v29.9.3-2496ED?style=flat&logo=docker&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker%20Compose-v5.7.0-2496ED?style=flat&logo=docker&logoColor=white)

Plataforma cinebridge em microsserviços, agora observável e com evolução autônoma. Ela recebe um projeto audiovisual e recomenda uma equipe técnica dentro do orçamento e do prazo.

São 5 serviços Node.js, 4 bancos PostgreSQL e um RabbitMQ, mais o stack de observabilidade: Prometheus, Grafana, Loki, Alloy e Jaeger. Tudo roda em containers orquestrados pelo Docker Compose.

Os três pilares:

- **Métricas:** `prom-client`, em `GET /metrics` de cada serviço.
- **Logs:** JSON com `pino`, coletados pelo Alloy e guardados no Loki.
- **Traços:** OpenTelemetry com exportação OTLP para o Jaeger, propagados por HTTP e pelo RabbitMQ.

O serviço `cinebridge-governanca` lê as métricas do Prometheus e ajusta o sistema sozinho, com quatro ações:

- troca a estratégia de recomendação;
- ajusta o cache;
- cria e remove réplicas;
- reduz a telemetria quando os volumes de observabilidade crescem.

## Índice

1. [Visão geral](#visão-geral)
2. [Início rápido](#início-rápido)
3. [Pré-requisitos](#pré-requisitos)
4. [Passo a passo](#passo-a-passo)
5. [Observabilidade](#observabilidade)
6. [Governança autônoma](#governança-autônoma)
7. [Variáveis de ambiente](#variáveis-de-ambiente)
8. [Endpoints e exemplos](#endpoints-e-exemplos)
9. [Segurança](#segurança)
10. [Testes e CI](#testes-e-ci)
11. [Organização do código](#organização-do-código)
12. [Solução de problemas](#solução-de-problemas)
13. [Compatibilidade](#compatibilidade)
14. [Documentação técnica](#documentação-técnica)

## Visão geral

O produtor envia o projeto para a API e recebe um profissional sugerido por papel. Depois aceita, rejeita ou substitui cada sugestão. Os profissionais respondem aos convites e, quando todos aceitam, a equipe é finalizada. A API não chama os outros serviços por HTTP: tudo passa pelo RabbitMQ.

| Serviço | Container | Porta (host:container) | Banco próprio (porta no host) | Responsabilidade |
|---|---|---|---|---|
| API | `cinebridge-api` | 3000:3000 | `recomendacoes-db` (5434) | Ponto de entrada REST; recomendação e orquestração da equipe |
| Profissionais | `cinebridge-profissionais` | 3001:3001 | `profissionais-db` (5432) | Cadastro, competências, avaliações e disponibilidades |
| Projetos | `cinebridge-projetos` | 3002:3002 | `projetos-db` (5433) | Ciclo de vida dos projetos (fonte de verdade) |
| Notificações | `cinebridge-notificacoes` | 3003:3003 | `notificacoes-db` (5435) | E-mails, mensagens internas e alertas (simulados) |
| Governança | `cinebridge-governanca` | 3004:3004 | — | Lê o Prometheus, avalia as regras e publica o estado desejado |
| Barramento | `cinebridge-mq` (`rabbitmq:3-management-alpine`) | 5672 e 15672 | — | Filas de mensagens, painel web e métricas (porta interna 15692) |
| Métricas | `prometheus` (`prom/prometheus:v3.16.0`) | 9090:9090 | volume `prometheus-dados` | Coleta o `/metrics` dos 5 serviços e do RabbitMQ |
| Painéis | `grafana` (`grafana/grafana:13.3.2`) | 3030:3000 | volume `grafana-dados` | Os 3 dashboards, criados por provisioning |
| Logs | `loki` (`grafana/loki:3.7.11`) | 3100:3100 | volume `loki-dados` | Armazena os logs (retenção de 7 dias) |
| Coletor | `alloy` (`grafana/alloy:v1.22.0`) | — | volume `alloy-dados` | Lê os logs dos containers cinebridge e envia ao Loki |
| Traços | `jaeger` (`jaegertracing/jaeger:2.20.0`) | 16686:16686 | volume `jaeger-dados` | Recebe OTLP (porta interna 4318) e mostra os traços |

Todos os containers ficam na rede `cinebridge-net` (driver bridge) e se encontram pelo nome.

```
                    HTTP :3000                      métricas (scrape por DNS)
 produtor ─────────► cinebridge-api ◄──────────────────── prometheus ◄── grafana
                       │  ▲   │                               ▲  ▲          │
   consulta-profissionais │   │ eventos-recomendacoes          │  │          ├── loki ◄── alloy (logs dos containers)
   consulta-projetos (RPC)│   ▼                                │  │          └── jaeger ◄── OTLP de todos os serviços
   cinebridge-profissionais   cinebridge-notificacoes          │  │
   cinebridge-projetos ──────► (eventos-projetos)              │  └── cinebridge-mq :15692
                                                               │
               cinebridge-governanca ── consulta o Prometheus ─┘
                       │  publica o estado desejado (fanout governanca.<serviço>)
                       └─► API do Docker (/var/run/docker.sock): cria e remove réplicas
```

| Fila ou exchange | Tipo | Quem publica | Quem consome | Conteúdo |
|---|---|---|---|---|
| `consulta-profissionais` | RPC | API | Profissionais | Listar candidatos, detalhar e registrar avaliação |
| `consulta-projetos` | RPC | API | Projetos | Salvar, buscar e finalizar projeto |
| `eventos-projetos` | Evento | Projetos | Notificações | `projeto.criado`, `projeto.atualizado`, `projeto.finalizado` |
| `eventos-recomendacoes` | Evento | API | Notificações | `recomendacao.gerada`, `convite.aceito`, `equipe.finalizada` etc. |
| `governanca.api`, `governanca.profissionais`, `governanca.projetos`, `governanca.notificacoes` | Exchange fanout (durável) com fila exclusiva por instância | Governança | Todas as instâncias do serviço, réplicas incluídas | Estado desejado: estratégia forçada, cache, compressão, nível de log e amostragem de traços |

As filas e exchanges são duráveis, as mensagens são persistentes e o publicador espera a confirmação do broker. Os consumidores só confirmam (ack) depois de tratar a mensagem.

Os cabeçalhos de cada mensagem levam `x-correlation-id` e `traceparent` (W3C). Por isso um `POST /projetos/recomendar` gera um único trace, que passa pela api, profissionais, projetos e notificações.

Se o serviço de profissionais ou o RabbitMQ estiver fora, a API responde com o catálogo em cache ou com recomendação parcial (`"fonteProfissionais":"CACHE"` ou `"INDISPONIVEL"`), nunca com erro 500.

## Início rápido

Com o Docker rodando, em PowerShell ou bash:

```bash
git clone https://github.com/Clown0o0/AV5-tpiII.git
cd AV5-tpiII
npm run preparar
docker compose up -d --build
docker compose ps
curl.exe http://localhost:3000/health
```

Depois, abra o Grafana em http://localhost:3030 (usuário `admin`, senha `admin`).

- Sem Node, troque `npm run preparar` pelos comandos do [passo 2](#2-criar-os-arquivos-env).
- No Ubuntu, use `curl` no lugar de `curl.exe`.
- Se alguma porta já estiver em uso (por exemplo, a 5432), veja o [passo 2](#2-criar-os-arquivos-env).

## Pré-requisitos

| Ferramenta | Versão | Para quê |
|---|---|---|
| Docker Desktop (Windows 10 ou superior, com WSL2) ou Docker Engine com o plugin Compose (Ubuntu 24.04.03 ou superior) | Docker 29.9.3 e Compose v5.7.0 testados; Compose v2 ou superior | Subir os containers |
| Git | qualquer recente | Clonar o repositório |
| curl | já vem no Windows 10+ (`curl.exe`) e no Ubuntu (`sudo apt install curl`, se faltar) | Chamar a API |
| Memória | 8 GB de RAM livres para o Docker recomendados (o stack completo usa cerca de 3 GB) | Rodar os 15 containers |
| Node.js 24 e npm (**opcional**) | 24 ou superior | Só para `npm run preparar`, `npm run exemplos` e `npm test`; há alternativa manual |

Não é preciso instalar PostgreSQL, RabbitMQ, Prometheus, Grafana, Loki nem Jaeger: todos rodam nos containers. No Docker Desktop, a memória fica em **Settings > Resources** (com WSL2, no arquivo `.wslconfig`).

## Passo a passo

### 1. Clonar

```bash
git clone https://github.com/Clown0o0/AV5-tpiII.git
cd AV5-tpiII
```

**Resultado esperado:** pasta `AV5-tpiII` com `docker-compose.yml`, `observabilidade/`, `servicos/` e `src/`.

### 2. Criar os arquivos `.env`

```bash
npm run preparar
```

**Resultado esperado:** seis linhas `criado:`, uma para o `.env` da raiz e uma para cada `servicos/<nome>`, incluindo `servicos/governanca`. Se o arquivo já existir, aparece `mantido:` e ele não é sobrescrito. Os arquivos são gravados em UTF-8 sem BOM.

Sem Node, faça a cópia manualmente.

PowerShell:

```powershell
foreach ($p in ".", "servicos/api", "servicos/profissionais", "servicos/projetos", "servicos/notificacoes", "servicos/governanca") { if (-not (Test-Path "$p/.env")) { Copy-Item "$p/.env.example" "$p/.env" } }
```

bash:

```bash
for p in . servicos/api servicos/profissionais servicos/projetos servicos/notificacoes servicos/governanca; do [ -f "$p/.env" ] || cp "$p/.env.example" "$p/.env"; done
```

O `.env` da raiz define as portas publicadas no host e o usuário e a senha do Grafana.

**Se uma porta já estiver ocupada**, troque o valor no `.env` da raiz. Por exemplo, um PostgreSQL instalado na máquina usa a 5432: troque `PROFISSIONAIS_DB_PORT=5432` por `PROFISSIONAIS_DB_PORT=55432`. Isso vale para todas as portas, inclusive Grafana, Prometheus, Loki, Jaeger e governança (veja a [tabela de portas](#portas-publicadas-env-da-raiz)).

A troca só muda a porta do host. Entre os containers, os serviços continuam usando as portas internas.

### 3. Construir e subir os containers

```bash
docker compose up -d --build
```

**Resultado esperado:**

- Na primeira vez, o Docker baixa as imagens (Node, PostgreSQL, RabbitMQ, Prometheus, Grafana, Loki, Alloy e Jaeger) e constrói as 5 imagens `cinebridge/*:atv5`.
- O comando termina com `Container cinebridge-governanca Started`.
- O `depends_on` garante a ordem: primeiro os bancos, o RabbitMQ, o Prometheus e o Jaeger; depois profissionais, projetos e notificações; depois a API; por último a governança e o Grafana.

### 4. Conferir a saúde

```bash
docker compose ps
```

**Resultado esperado:** 15 containers `Up`. Os que têm healthcheck aparecem como `(healthy)`. Loki e Alloy aparecem só como `Up`, porque as imagens deles não têm shell nem cliente HTTP para um healthcheck.

A governança leva de 60 a 90 segundos para ficar `healthy`, porque espera a API. Depois disso:

```bash
curl.exe http://localhost:3000/health
curl.exe http://localhost:3001/health
curl.exe http://localhost:3002/health
curl.exe http://localhost:3003/health
curl.exe http://localhost:3004/health
```

**Resultado esperado:**

- Nos quatro primeiros: `{"status":"ok","banco":"ok","mensageria":"ok"}`.
- Na governança: `{"status":"ok","mensageria":"ok","prometheus":"ok"}`.
- Se um recurso cair, o `/health` responde 503 com `"status":"indisponivel"`.

### 5. Ver as métricas

```bash
curl.exe http://localhost:3000/metrics
```

**Resultado esperado:** texto no formato do Prometheus. Ele traz `cinebridge_http_requisicoes_total`, `cinebridge_http_requisicao_duracao_segundos_bucket`, `process_cpu_seconds_total` e `process_resident_memory_bytes`, todos com o rótulo `servico="api"`, além das métricas de domínio (veja [Observabilidade](#observabilidade)). As portas 3001 a 3004 respondem do mesmo jeito.

### 6. Popular os profissionais

```bash
docker compose exec cinebridge-profissionais npm run db:seed
```

**Resultado esperado:** `Limpando dados e gerando 300 profissionais...`, `300/300` e `Seed concluído...`. Para a carga com 10.000 profissionais:

```bash
docker compose exec -e SEED_PROFISSIONAIS=10000 cinebridge-profissionais npm run db:seed
docker compose restart cinebridge-api
```

### 7. Gerar os exemplos com a data atual (opcional, precisa de Node)

```bash
npm run exemplos
```

**Resultado esperado:** `Exemplos gravados em exemplos/gerados com dataEntrega = AAAA-MM-DD` e 9 arquivos em `exemplos/gerados/`. Sem Node, use os arquivos de `exemplos/` diretamente: troque `exemplos/gerados/` por `exemplos/` nos comandos e ajuste `dataEntrega` para uma data futura.

### 8. Gerar tráfego

Uma recomendação, com um `x-correlation-id` escolhido por você:

```bash
curl.exe -i -X POST http://localhost:3000/projetos/recomendar -H "content-type: application/json" -H "x-correlation-id: demo-001" --data-binary "@exemplos/gerados/documentario.json"
```

**Resultado esperado:** `HTTP/1.1 201`, o cabeçalho `x-correlation-id: demo-001` na resposta e o corpo com `projeto`, `recomendacao` e `"fonteProfissionais":"REPOSITORIO"`. Sem o cabeçalho na requisição, a API gera um UUID e o devolve no mesmo cabeçalho.

Para alimentar os painéis, repita várias vezes.

PowerShell:

```powershell
1..50 | ForEach-Object { curl.exe -s -o NUL -X POST http://localhost:3000/projetos/recomendar -H "content-type: application/json" --data-binary "@exemplos/gerados/documentario.json" }
```

bash:

```bash
for i in $(seq 1 50); do curl -s -o /dev/null -X POST http://localhost:3000/projetos/recomendar -H "content-type: application/json" --data-binary "@exemplos/gerados/documentario.json"; done
```

Para os indicadores de negócio (convites, formação de equipe e receita), siga o fluxo completo dos [exemplos 1 a 3](#exemplos-na-ordem): recomendar, aceitar os membros e responder os convites.

### 9. Abrir os dashboards no Grafana

Abra http://localhost:3030 e entre com o usuário e a senha do `.env` da raiz (padrão `admin`/`admin`). Não há acesso anônimo. Em **Dashboards > cinebridge** estão os três painéis:

- **Saúde Operacional:** latência p50/p90/p99 por serviço, taxa de erros, CPU e memória por container e filas do RabbitMQ. Os limiares aparecem em cores: verde, amarelo e vermelho.
- **Inteligência de Negócio:** recomendações por hora, taxa de aceitação de convites, tempo médio de formação de equipe, projetos ativos por gênero, receita potencial e taxa de entrega das notificações.
- **Evolução Dinâmica:** latência, acerto do cache e score médio por estratégia, lado a lado com as mudanças automáticas (estratégia ativa, TTL e tamanho do cache, compressão, amostragem, nível de log, réplicas e ações da governança). Cada ação aparece também como anotação laranja nos gráficos, para comparar o antes e o depois.

### 10. Conferir os targets no Prometheus

Abra http://localhost:9090/targets.

**Resultado esperado:** 6 jobs com estado `UP`: `cinebridge-api`, `cinebridge-profissionais`, `cinebridge-projetos`, `cinebridge-notificacoes`, `cinebridge-governanca` e `rabbitmq`. Os serviços são descobertos por DNS na rede (`dns_sd_configs`), então as réplicas criadas pela governança entram sozinhas como targets novos do mesmo job.

### 11. Ver um trace no Jaeger

Abra http://localhost:16686, escolha o serviço `cinebridge-api`, a operação `POST /projetos/recomendar` e clique em **Find Traces**. Com a amostragem padrão de 20%, faça pelo menos 5 requisições no passo 8 antes.

**Resultado esperado:** um trace com spans de `cinebridge-api`, `cinebridge-profissionais`, `cinebridge-projetos` e `cinebridge-notificacoes`. Ele inclui `POST /projetos/recomendar`, `consultar consulta-projetos`, `atender consulta-projetos`, `consultar consulta-profissionais`, `estrategia COSSENO`, `publicar eventos-recomendacoes` e `consumir eventos-recomendacoes`.

### 12. Consultar os logs no Grafana (Loki)

No Grafana, abra **Explore**, escolha a fonte **Loki** e rode:

```
{servico="api"} | json
```

**Resultado esperado:** linhas JSON com `timestamp`, `nivel`, `servico`, `correlacaoId`, `traceId`, `spanId` e `mensagem`.

Para seguir uma requisição por todos os serviços:

```
{servico=~".+"} |= "demo-001"
```

Os rótulos `servico` e `nivel` vêm do próprio JSON, então filtros como `{servico="notificacoes", nivel="warn"}` também funcionam. Ao abrir uma linha, o campo `traceId` vira um link para o trace no Jaeger.

### 13. Ver a governança agir

Siga a seção [Governança autônoma](#governança-autônoma).

### 14. Parar

```bash
docker compose down
```

**Resultado esperado:** containers e rede removidos; os dados continuam nos volumes. Ao encerrar, a governança remove as réplicas que criou. Para apagar também os dados (bancos, filas, métricas, logs, traços e Grafana):

```bash
docker compose down -v
```

## Observabilidade

### Métricas (`GET /metrics`, prom-client)

Cada serviço tem o próprio `Registry` e expõe as métricas padrão do processo (CPU, memória, heap, event loop) com o rótulo `servico`. Como há um processo Node por container, CPU e memória por container saem dessas métricas, sem cAdvisor.

| Métrica | Serviço | Tipo | Rótulos |
|---|---|---|---|
| `cinebridge_http_requisicoes_total` | todos | counter | `metodo`, `rota`, `status` |
| `cinebridge_http_requisicao_duracao_segundos` | todos | histogram | `metodo`, `rota`, `status` |
| `cinebridge_http_erros_total` | todos | counter (status 4xx e 5xx) | `metodo`, `rota`, `status` |
| `cinebridge_http_payload_bytes` | todos | histogram | `metodo`, `rota`, `direcao` (`requisicao`/`resposta`) |
| `process_cpu_seconds_total`, `process_resident_memory_bytes`, `nodejs_heap_size_used_bytes` | todos | padrão do prom-client | `servico` |
| `cinebridge_profissionais_cadastrados` | profissionais | gauge (lido do banco a cada `METRICAS_INTERVALO_S`) | — |
| `cinebridge_profissionais_por_especialidade` | profissionais | gauge | `especialidade` |
| `cinebridge_projetos_ativos` | projetos | gauge (projetos sem equipe finalizada) | `genero` |
| `cinebridge_recomendacao_estrategia_duracao_segundos` | api | histogram (`MetricasDecorator` na pilha de decoradores) | `estrategia` |
| `cinebridge_recomendacoes_geradas_total` | api | counter | `estrategia`, `motivo` |
| `cinebridge_convites_respondidos_total` | api | counter | `resposta` (`aceito`/`recusado`) |
| `cinebridge_formacao_equipe_segundos` | api | histogram (da criação do projeto até a equipe finalizada) | — |
| `cinebridge_cache_recomendacao_consultas_total` | api | counter | `resultado` (`acerto`/`falha`) |
| `cinebridge_equipe_compatibilidade` | api | histogram (índice do `CompatibilidadeEquipeVisitor`, usado como medida da precisão) | `estrategia` |
| `cinebridge_receita_potencial_reais_total` | api | counter (orçamento dos projetos finalizados × `COMISSAO_PLATAFORMA`) | — |
| `cinebridge_notificacoes_entregas_total` | notificacoes | counter | `canal` (`email`/`mensagem-interna`), `resultado` (`ok`/`falha`) |
| `cinebridge_config_estrategia_forcada`, `cinebridge_config_cache_ligado`, `cinebridge_config_cache_ttl_segundos`, `cinebridge_config_cache_tamanho`, `cinebridge_config_compressao_nivel`, `cinebridge_config_amostragem_tracos`, `cinebridge_config_nivel_log` | api e demais serviços | gauge (estado da configuração dinâmica) | `estrategia` ou `nivel` |
| `cinebridge_config_alteracoes_total` | api e demais serviços | counter | `tipo` |
| `cinebridge_governanca_acoes_total` | governança | counter | `regra`, `decisao` |
| `cinebridge_governanca_valor_observado` | governança | gauge | `regra`, `alvo` |
| `cinebridge_governanca_replicas` | governança | gauge | `servico_alvo` |
| `cinebridge_governanca_ciclos_total` | governança | counter | — |

### Logs (pino)

Cada linha é um JSON na saída padrão, com os campos `timestamp` (ISO 8601), `nivel`, `servico`, `correlacaoId`, `traceId`, `spanId` e `mensagem`, mais os metadados de cada evento.

O nível mínimo vem de `LOG_LEVEL`, e a governança pode mudá-lo em tempo de execução. O `correlacaoId` vem do cabeçalho `x-correlation-id`: se faltar, a API gera um UUID. Ele é devolvido na resposta e repassado nos cabeçalhos das mensagens do RabbitMQ.

O Alloy lê os logs dos containers que têm o rótulo `cinebridge.servico` pelo socket do Docker e os envia ao Loki, com os rótulos `servico`, `nivel` e `container`. A rotação dos arquivos de log é estática no compose (`json-file` com `max-size: 10m` e `max-file: 3`). A retenção é de 7 dias no Loki, 7 dias e 1 GB no Prometheus e 7 dias no Jaeger.

### Traços (OpenTelemetry)

Cada serviço cria spans para:

- cada requisição HTTP;
- cada publicação, consumo e consulta RPC no RabbitMQ;
- cada execução de estratégia de recomendação.

O `traceparent` (W3C) segue nos cabeçalhos HTTP e nas mensagens. A exportação é por OTLP/HTTP para `OTEL_EXPORTER_OTLP_ENDPOINT`. Se a variável estiver vazia ou o Jaeger estiver fora do ar, o serviço continua normalmente: os spans são descartados sem erro.

A taxa de amostragem começa em `OTEL_TRACES_SAMPLER_ARG` e pode ser alterada pela governança sem reiniciar. Os spans filhos seguem a decisão do pai, então um trace nunca fica pela metade.

## Governança autônoma

O `cinebridge-governanca` roda um ciclo a cada `GOVERNANCA_INTERVALO_S`. Em cada ciclo, ele:

1. consulta o Prometheus (`/api/v1/query`);
2. avalia as quatro regras;
3. publica o **estado desejado** de cada serviço num exchange fanout do RabbitMQ.

O estado é republicado a cada ciclo. Assim, réplicas novas ou reiniciadas recebem a configuração atual, e aplicar o mesmo estado duas vezes não muda nada. Um campo ausente no estado significa "valor original do serviço".

Toda ação gera um log de auditoria (`"auditoria":true`) com regra, métrica, valor observado, limite, decisão, alvo, antes e depois. Ela também incrementa `cinebridge_governanca_acoes_total`.

| Regra | Condição (padrão do enunciado) | Ação | Volta quando |
|---|---|---|---|
| Latência | p95 de `POST /projetos/recomendar` acima de 2 s por mais de 5 min | Força a estratégia `ORCAMENTO_REDUZIDO` (a mais rápida) na API | O p95 fica abaixo de 50% do limite pela mesma janela; sem tráfego conta como 0 |
| Cache | Taxa de acerto abaixo de 30% | Aumenta TTL e tamanho (passo e teto configuráveis) | Acima de 80%, reduz o TTL (até o piso); há cooldown entre ajustes |
| Réplicas | CPU média do serviço acima de 0,7 núcleo por mais de 10 min | Cria um container réplica (no máximo `GOVERNANCA_REPLICAS_MAX` por serviço, com cooldown) | CPU abaixo de 0,3 pela mesma janela: remove as réplicas extras |
| Volume | Volumes `loki-dados`, `jaeger-dados` e `prometheus-dados` acima de `GOVERNANCA_VOLUME_MAX_MB` (API do Docker, `/system/df`) | Amostragem de traços em `GOVERNANCA_AMOSTRAGEM_REDUZIDA` e log mínimo `warn` em todos os serviços | Abaixo de 70% do limite: restaura os valores originais |

A réplica é criada pela API do Docker a partir do container base. Ela tem:

- a mesma imagem e as mesmas variáveis de ambiente;
- a rede `cinebridge-net` e o alias do serviço, para que o DNS e o Prometheus a encontrem;
- os rótulos `cinebridge.replica=true` e `cinebridge.base`;
- o nome `<base>-rN`;
- **nenhuma porta publicada no host**.

Ela não leva os rótulos de serviço do Compose, para que um novo `docker compose up` não a apague. A governança remove as réplicas quando encerra.

### Demonstração com limites reduzidos

Os padrões exigem minutos de carga real. Para ver as quatro ações em poucos minutos, use limites reduzidos. Edite **somente** o `servicos/governanca/.env` da sua cópia local (ele não vai para o Git) e troque estas linhas:

```
GOVERNANCA_INTERVALO_S=10
GOVERNANCA_COOLDOWN_S=30
GOVERNANCA_LATENCIA_LIMITE_S=0.02
GOVERNANCA_LATENCIA_JANELA_S=30
GOVERNANCA_CACHE_ACERTO_MIN=0.99
GOVERNANCA_CPU_ALTA=0.12
GOVERNANCA_CPU_BAIXA=0.08
GOVERNANCA_CPU_JANELA_S=30
GOVERNANCA_REPLICAS_MAX=1
```

Aplique e deixe uma carga **contínua** rodando num segundo terminal. Com carga contínua, a latência não cai, e a estratégia só volta quando você para a carga.

```bash
docker compose up -d cinebridge-governanca
```

PowerShell:

```powershell
while ($true) { curl.exe -s -o NUL -X POST http://localhost:3000/projetos/recomendar -H "content-type: application/json" --data-binary "@exemplos/gerados/documentario.json" }
```

bash:

```bash
while true; do curl -s -o /dev/null -X POST http://localhost:3000/projetos/recomendar -H "content-type: application/json" --data-binary "@exemplos/gerados/documentario.json"; done
```

Acompanhe as decisões:

```bash
docker compose logs -f cinebridge-governanca
```

**Resultado esperado, em 1 a 2 minutos de carga:**

- `"decisao":"aumentar-cache"`: o acerto do cache ficou abaixo do mínimo de 0,99. Como o máximo continua em 0,8, quando o acerto passa de 0,99 aparece também `"decisao":"reduzir-ttl"`: o TTL se ajusta nos dois sentidos.
- `"decisao":"forcar-estrategia"`, com `"depois":"ORCAMENTO_REDUZIDO"`: as novas recomendações saem com `"estrategia":"ORCAMENTO_REDUZIDO"`.
- `"decisao":"criar-replica"`, com `"alvo":"cinebridge-api-r1"` (a API passa de 0,12 núcleo sob a carga). `docker ps --filter label=cinebridge.replica=true` mostra os containers novos, sem porta no host, e o Prometheus (http://localhost:9090/targets) passa a ter dois targets no job `cinebridge-api`.

Na API, `docker compose logs cinebridge-api` mostra `configuração dinâmica alterada` com o antes e o depois.

Pare a carga (Ctrl+C). Em cerca de 30 a 60 segundos, aparecem:

- `"decisao":"restaurar-estrategia"`: a estratégia volta à original;
- `"decisao":"remover-replicas"`: a CPU caiu abaixo de 0,08.

Para ver as outras duas ações, troque estas linhas no mesmo `.env`:

```
GOVERNANCA_CACHE_ACERTO_MIN=0.3
GOVERNANCA_CACHE_ACERTO_MAX=0.5
GOVERNANCA_VOLUME_MAX_MB=1
```

Depois rode `docker compose up -d cinebridge-governanca` e deixe a carga rodar de novo por cerca de 1 minuto. Aparecem:

- `"decisao":"reduzir-ttl"`: o acerto do cache ficou acima de 0,5;
- `"decisao":"reduzir-telemetria"`: os volumes passaram de 1 MB. Os serviços passam a amostrar 10% dos traços e a registrar só `warn` ou acima, e o painel **Evolução Dinâmica** mostra a amostragem e o nível de log mudando.

Para voltar aos padrões, copie de novo o `servicos/governanca/.env.example` sobre o `.env` e rode `docker compose up -d cinebridge-governanca`.

**Réplicas e limpeza.** As réplicas existem enquanto a governança está no ar. A governança as remove em três casos:

- quando a CPU cai;
- quando ela é encerrada (`docker compose down`, `stop` ou `up -d` que a recria);
- quando ela é reconfigurada.

Se a governança for morta à força (`docker kill`) com réplicas ativas, remova-as manualmente:

```bash
docker rm -f $(docker ps -aq --filter label=cinebridge.replica=true)
```

No PowerShell:

```powershell
docker ps -aq --filter label=cinebridge.replica=true | ForEach-Object { docker rm -f $_ }
```

**Limitação:** as réplicas da API não recebem tráfego HTTP externo, porque não há balanceador de carga na frente da porta 3000 (fora do escopo). Elas recebem as mensagens de governança e são monitoradas pelo Prometheus. As réplicas de profissionais, projetos e notificações dividem o trabalho das filas do RabbitMQ.

## Variáveis de ambiente

Cada serviço lê o próprio `servicos/<nome>/.env` (via `env_file` no compose). Os hosts são os **nomes dos containers**.

| Variável | Serviços | Padrão no `.env.example` | Descrição |
|---|---|---|---|
| `PORT` | todos | 3000, 3001, 3002, 3003, 3004 | Porta HTTP dentro do container |
| `HOST` | todos | `0.0.0.0` | Interface de escuta |
| `LOG_LEVEL` | todos | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` ou `silent`; a governança pode mudá-lo em execução |
| `DATABASE_URL` | api, profissionais, projetos, notificacoes | `postgresql://cinebridge:cinebridge@<nome>-db:5432/<banco>?schema=public` | Banco do serviço |
| `RABBITMQ_URL` | todos | `amqp://guest:guest@cinebridge-mq:5672` | Conexão com o RabbitMQ |
| `MENSAGENS_TIMEOUT_MS` | api, profissionais, projetos, notificacoes | `10000` | Prazo de resposta das consultas por fila (RPC) |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | todos | `http://jaeger:4318` | Destino OTLP/HTTP dos traços (vazio = não exporta) |
| `OTEL_TRACES_SAMPLER_ARG` | todos | `0.2` | Taxa inicial de amostragem de traços (0 a 1). Com 0.2, 1 em cada 5 requisições gera trace; os serviços seguintes seguem a decisão de quem iniciou, então o trace sai completo. Use `1` para registrar todas |
| `CATALOGO_TTL_MS` | api | `60000` | Validade do catálogo de profissionais em cache |
| `PROFISSIONAIS_TIMEOUT_MS` | api | `1500` | Prazo do serviço de profissionais antes do fallback |
| `ARMAZENAMENTO` | api | `local` | `local`, `s3` ou `google` (simulados) |
| `PAGAMENTO` | api | `stripe` | `stripe`, `pagseguro` ou `paypal` (simulados) |
| `DECORADORES` | api | `cache,auditoria` | Pilha de decoradores da recomendação (`cache`, `auditoria`, `compressao`; vazio = nenhum) |
| `DECORADORES_POR_PRODUTOR` | api | vazio | JSON como `{"produtor-1":["cache","compressao"]}` |
| `COMISSAO_PLATAFORMA` | api | `0.05` | Fração do orçamento usada na métrica de receita potencial (0 a 1) |
| `PROFISSIONAIS` | profissionais | `interno` | `interno`, `linkedin` ou `indeed` (simulados) |
| `SEED_PROFISSIONAIS` | profissionais | `300` | Quantidade gerada pelo `npm run db:seed` |
| `METRICAS_INTERVALO_S` | profissionais, projetos | `15` | Intervalo de atualização das métricas lidas do banco |
| `PROMETHEUS_URL` | governanca | `http://prometheus:9090` | API de consulta do Prometheus |
| `DOCKER_SOCKET` | governanca | `/var/run/docker.sock` | Socket da API do Docker |
| `GOVERNANCA_INTERVALO_S` | governanca | `30` | Intervalo entre ciclos |
| `GOVERNANCA_COOLDOWN_S` | governanca | `300` | Espera mínima entre ações de cache e de réplicas |
| `GOVERNANCA_LATENCIA_LIMITE_S` | governanca | `2` | Limite do p95 de `POST /projetos/recomendar` |
| `GOVERNANCA_LATENCIA_JANELA_S` | governanca | `300` | Tempo acima (ou abaixo de 50%) do limite antes de agir |
| `GOVERNANCA_ESTRATEGIA_RAPIDA` | governanca | `ORCAMENTO_REDUZIDO` | Estratégia forçada pela regra de latência |
| `GOVERNANCA_CACHE_ACERTO_MIN` / `GOVERNANCA_CACHE_ACERTO_MAX` | governanca | `0.3` / `0.8` | Faixa da taxa de acerto do cache |
| `GOVERNANCA_CACHE_TTL_PASSO_MS`, `GOVERNANCA_CACHE_TTL_MIN_MS`, `GOVERNANCA_CACHE_TTL_MAX_MS` | governanca | `30000`, `10000`, `600000` | Passo, piso e teto do TTL |
| `GOVERNANCA_CACHE_TAMANHO_PASSO`, `GOVERNANCA_CACHE_TAMANHO_MAX` | governanca | `256`, `4096` | Passo e teto do tamanho do cache |
| `GOVERNANCA_CPU_ALTA` / `GOVERNANCA_CPU_BAIXA` | governanca | `0.7` / `0.3` | Limites de CPU (fração de um núcleo, por container) |
| `GOVERNANCA_CPU_JANELA_S` | governanca | `600` | Tempo acima ou abaixo do limite antes de criar ou remover réplicas |
| `GOVERNANCA_REPLICAS_MAX` | governanca | `3` | Réplicas extras por serviço |
| `GOVERNANCA_VOLUME_MAX_MB` | governanca | `5120` | Limite somado dos volumes de observabilidade; o badger do Jaeger já reserva cerca de 2,3 GB ao ser criado |
| `GOVERNANCA_VOLUMES` | governanca | `loki-dados,jaeger-dados,prometheus-dados` | Volumes medidos (com ou sem o prefixo do projeto) |
| `GOVERNANCA_AMOSTRAGEM_REDUZIDA` | governanca | `0.1` | Amostragem aplicada quando o volume passa do limite |

Credenciais: bancos com `cinebridge`/`cinebridge`; RabbitMQ com `guest`/`guest` (padrão da imagem); Grafana com `GRAFANA_USUARIO`/`GRAFANA_SENHA` do `.env` da raiz (padrão `admin`/`admin`; troque antes de expor a máquina).

### Portas publicadas (`.env` da raiz)

O Docker Compose lê o `.env` da raiz automaticamente. Troque um valor quando a porta do host estiver ocupada.

| Variável | Padrão | Container |
|---|---|---|
| `API_PORT` | 3000 | `cinebridge-api` |
| `PROFISSIONAIS_PORT` | 3001 | `cinebridge-profissionais` |
| `PROJETOS_PORT` | 3002 | `cinebridge-projetos` |
| `NOTIFICACOES_PORT` | 3003 | `cinebridge-notificacoes` |
| `GOVERNANCA_PORT` | 3004 | `cinebridge-governanca` |
| `PROFISSIONAIS_DB_PORT` | 5432 | `profissionais-db` |
| `PROJETOS_DB_PORT` | 5433 | `projetos-db` |
| `RECOMENDACOES_DB_PORT` | 5434 | `recomendacoes-db` |
| `NOTIFICACOES_DB_PORT` | 5435 | `notificacoes-db` |
| `RABBITMQ_PORT` | 5672 | `cinebridge-mq` (AMQP) |
| `RABBITMQ_UI_PORT` | 15672 | `cinebridge-mq` (painel web) |
| `GRAFANA_PORT` | 3030 | `grafana` |
| `PROMETHEUS_PORT` | 9090 | `prometheus` |
| `LOKI_PORT` | 3100 | `loki` |
| `JAEGER_UI_PORT` | 16686 | `jaeger` (interface web) |

| Variável | Padrão | Uso |
|---|---|---|
| `GRAFANA_USUARIO` | `admin` | Usuário administrador do Grafana |
| `GRAFANA_SENHA` | `admin` | Senha do administrador do Grafana |

## Endpoints e exemplos

Todas as rotas de negócio ficam na API (`http://localhost:3000`). Os outros serviços expõem só `GET /health` e `GET /metrics`. Toda resposta traz o cabeçalho `x-correlation-id`.

| Método | Caminho | Sucesso | O que faz |
|---|---|---|---|
| POST | `/projetos/recomendar` | 201 | Recebe o projeto (com `papeis` ou `servicoPrincipal`, ou um `modelo` + ajustes) e devolve `projeto`, `recomendacao` e `fonteProfissionais` |
| GET | `/projetos/modelos` | 200 | Chaves aceitas em `modelo` |
| PATCH | `/projetos/:id` | 200 | Altera `orcamentoTotal`, `dataEntrega` ou `estrategia` e reavalia se a mudança for grande |
| GET | `/recomendacoes/:id` | 200 | Equipe, histórico e convites |
| GET | `/recomendacoes/:id/relatorio` | 200 | Relatório, validação e compatibilidade |
| POST | `/recomendacoes/:id/membros/:papel/aceitar` | 201 | Aceita a sugestão e convida o profissional |
| POST | `/recomendacoes/:id/membros/:papel/rejeitar` | 200 | Rejeita a sugestão |
| POST | `/recomendacoes/:id/membros/:papel/substituir` | 200 | Nova sugestão só para o papel |
| POST | `/convites/:id/responder` | 200 | `{"aceito": true}` ou `{"aceito": false}`; com todos aceitos, a equipe é finalizada e o projeto também |
| POST | `/projetos/:projetoId/arquivos` | 201 | Anexa roteiro, storyboard ou amostra de vídeo |
| GET | `/projetos/:projetoId/arquivos` | 200 | Lista os arquivos do projeto |
| GET | `/projetos/:projetoId/arquivos/:arquivoId` | 200 | Metadados e conteúdo em base64 |
| POST | `/recomendacoes/:recomendacaoId/pagamentos` | 201 | Paga o membro confirmado do `papel` |
| GET | `/pagamentos/:pagamentoId` | 200 | Status do pagamento |
| POST | `/pagamentos/:pagamentoId/cancelamento` | 200 | Cancela o pagamento |
| GET | `/profissionais/:profissionalId` | 200 | Perfil do profissional (consulta ao serviço de profissionais) |
| POST | `/profissionais/:profissionalId/avaliacoes` | 201 | Registra a avaliação do produtor |
| GET | `/health` | 200 ou 503 | `{"status":"ok","banco":"ok","mensageria":"ok"}` |
| GET | `/metrics` | 200 | Métricas no formato do Prometheus |

Papéis: `DIRETOR`, `DIRETOR_FOTOGRAFIA`, `SONOPLASTA`, `EDITOR`, `ROTEIRISTA`, `EFEITOS_VISUAIS`. Os erros têm sempre o formato `{"erro": "CODIGO", "mensagem": "..."}`:

| Status | `erro` | Quando |
|---|---|---|
| 400 | `REQUISICAO_INVALIDA` | JSON malformado, campo faltando, valor fora do schema |
| 404 | `NAO_ENCONTRADO` | Projeto, recomendação, convite, arquivo, pagamento ou profissional inexistente |
| 409 | `ESTADO_INVALIDO` | Ação que o estado não permite |
| 422 | `VALIDACAO` | Regra de negócio (data no passado, papel repetido, nota fora de 1 a 5 etc.) |
| 503 | `SERVICO_INDISPONIVEL` | O serviço de projetos (ou o RabbitMQ) não respondeu no prazo; profissionais têm fallback e não chegam a este erro na recomendação |
| 500 | `ERRO_INTERNO` | Falha inesperada; o detalhe fica no log |

### Exemplos (na ordem)

Rode da raiz do projeto, com os containers `healthy`, o seed feito e depois de `npm run exemplos`. Este fluxo alimenta o dashboard **Inteligência de Negócio**. Troque `ID_...` pelos valores das respostas anteriores.

**1. Documentário.** Anote `projeto.id`, `recomendacao.id` e o `profissionalId` do `DIRETOR`:

```bash
curl.exe -X POST http://localhost:3000/projetos/recomendar -H "content-type: application/json" --data-binary "@exemplos/gerados/documentario.json"
```

Resposta 201: `{"projeto":{"id":"...","tipoCaptacao":"DOCUMENTARIO",...},"recomendacao":{"id":"...","status":"EM_ANDAMENTO","equipe":[{"papel":"DIRETOR","profissionalId":"...","status":"SUGERIDO",...},...]},"fonteProfissionais":"REPOSITORIO"}`.

**2. Aceitar cada membro** (`DIRETOR`, `ROTEIRISTA` e `SONOPLASTA`). Anote o `convite.id` de cada um:

```bash
curl.exe -X POST http://localhost:3000/recomendacoes/ID_DA_RECOMENDACAO/membros/DIRETOR/aceitar
```

Resposta 201 com `"convite":{"id":"...","status":"PENDENTE",...}`.

**3. Responder cada convite:**

```bash
curl.exe -X POST http://localhost:3000/convites/ID_DO_CONVITE/responder -H "content-type: application/json" --data-binary "@exemplos/gerados/resposta-convite.json"
```

Resposta 200. No último, `"equipeFinalizada":true`: a recomendação passa a `FINALIZADA`, a API pede ao serviço de projetos para finalizar o projeto e chegam às notificações `equipe.finalizada` e `projeto.finalizado`.

**4. Consultar a equipe e o relatório:**

```bash
curl.exe http://localhost:3000/recomendacoes/ID_DA_RECOMENDACAO
curl.exe http://localhost:3000/recomendacoes/ID_DA_RECOMENDACAO/relatorio
```

**5. Ver e avaliar um profissional** (o `profissionalId` do diretor):

```bash
curl.exe http://localhost:3000/profissionais/ID_DO_PROFISSIONAL
curl.exe -X POST http://localhost:3000/profissionais/ID_DO_PROFISSIONAL/avaliacoes -H "content-type: application/json" --data-binary "@exemplos/gerados/avaliar-profissional.json"
```

Respostas: 200 com `id`, `nome`, `especialidades`, `competencias` e `mediaAvaliacoes`, depois 201 `{"profissionalId":"...","autorId":"produtor-4","nota":5,...}`. A avaliação é gravada no `profissionais-db`.

**6. Pagar o diretor confirmado, consultar e cancelar:**

```bash
curl.exe -X POST http://localhost:3000/recomendacoes/ID_DA_RECOMENDACAO/pagamentos -H "content-type: application/json" --data-binary "@exemplos/gerados/pagar-profissional.json"
curl.exe http://localhost:3000/pagamentos/ID_DO_PAGAMENTO
curl.exe -X POST http://localhost:3000/pagamentos/ID_DO_PAGAMENTO/cancelamento
```

**7. Outros tipos de projeto e alteração:**

```bash
curl.exe -X POST http://localhost:3000/projetos/recomendar -H "content-type: application/json" --data-binary "@exemplos/gerados/projeto-servicos.json"
curl.exe -X POST http://localhost:3000/projetos/recomendar -H "content-type: application/json" --data-binary "@exemplos/gerados/animacao.json"
curl.exe -X PATCH http://localhost:3000/projetos/ID_DO_PROJETO_DA_ANIMACAO -H "content-type: application/json" --data-binary "@exemplos/gerados/alterar-projeto.json"
curl.exe -X POST http://localhost:3000/projetos/recomendar -H "content-type: application/json" --data-binary "@exemplos/gerados/modelo-publicitario.json"
```

O PATCH responde 200 com `"reavaliada":true` e gera o evento `projeto.atualizado` no serviço de projetos.

**8. Fallback com o serviço de profissionais parado:**

```bash
docker compose stop cinebridge-profissionais
```

Espere pouco mais de 60 segundos (`CATALOGO_TTL_MS`), para o catálogo em memória da API vencer, e então:

```bash
curl.exe -X POST http://localhost:3000/projetos/recomendar -H "content-type: application/json" --data-binary "@exemplos/gerados/animacao.json"
docker compose start cinebridge-profissionais
```

**Resultado esperado:** 201 com `"fonteProfissionais":"CACHE"` (equipe montada com o último catálogo recebido), em cerca de 1,5 s (`PROFISSIONAIS_TIMEOUT_MS`) e sem erro 500. No Prometheus, o job `cinebridge-profissionais` fica sem target, porque a descoberta é por DNS e o container parado deixa de ser resolvido. No painel **Saúde Operacional**, as séries do serviço param. Antes dos 60 segundos, a resposta ainda vem `"REPOSITORIO"`, porque o catálogo continua válido. Se a API for reiniciada com o serviço parado, não há cache: vem `"fonteProfissionais":"INDISPONIVEL"` e `"parcial":true`. Rotas que dependem só do serviço parado, como `GET /profissionais/:id`, respondem 503 `SERVICO_INDISPONIVEL` depois de `MENSAGENS_TIMEOUT_MS`.

## Segurança

- **Socket do Docker.** Montar `/var/run/docker.sock` dá a um container controle total do Docker do host, o que equivale a acesso de root na máquina. Por isso o socket só é montado em dois containers:
  - `cinebridge-governanca`, que precisa criar e remover réplicas e medir os volumes;
  - `alloy`, para ler os logs dos containers. Ele é montado com `:ro`, mas isso não restringe a API do Docker.

  A proteção real é que nenhum serviço de domínio, banco ou outro componente do stack recebe o socket.
- **O que a governança pode tocar:**
  - só lista e replica containers com o rótulo `cinebridge.escalavel=true` (os 4 serviços de domínio);
  - antes de remover, confirma no Docker que o container tem `cinebridge.escalavel=true` e `cinebridge.replica=true`;
  - bancos, RabbitMQ, o stack de observabilidade e a própria governança não têm o rótulo e nunca são alterados;
  - há teto de réplicas por serviço (`GOVERNANCA_REPLICAS_MAX`) e um intervalo mínimo entre ações (`GOVERNANCA_COOLDOWN_S`).
- **Usuário root.** O `cinebridge-governanca` é o único serviço cinebridge que roda como root, porque o socket pertence ao root (no Linux, ao grupo `docker`). Os outros 4 serviços rodam como o usuário `node`.
- **Grafana.** O login vem do `.env` da raiz (`GRAFANA_USUARIO`/`GRAFANA_SENHA`, padrão `admin`/`admin`). O acesso anônimo e o cadastro de usuários estão desligados. Troque a senha se a máquina for acessível pela rede.
- **Arquivos `.env`.** Eles ficam fora do Git (`.gitignore`) e fora das imagens (`.dockerignore`) e não saem da máquina.

## Testes e CI

Os testes não precisam de Docker, banco nem RabbitMQ: usam repositórios em memória, o barramento em memória, o `amqplib` simulado, um Prometheus falso, um relógio falso e um servidor `node:http` falso no lugar da API do Docker.

```bash
npm ci
npm test
```

**Resultado esperado:** `Test Suites: 55 passed, 55 total`, `Tests: 598 passed, 598 total` e cobertura acima de 96% em todos os critérios (mínimo exigido: 90%). Use `npm test`, e não `npx jest`.

Além dos testes das ATVs anteriores, há testes para:

- o formato do `/metrics` e os rótulos;
- o JSON dos logs com os campos obrigatórios;
- um trace único (mesmo `traceId`) e o `correlacaoId` passando pela api, profissionais, projetos e notificações, pelo barramento em memória;
- o `MetricasDecorator`, que não altera o resultado da recomendação;
- o `/health`, que continua igual;
- cada regra da governança: só age depois da janela, histerese, teto, cooldown, rótulos e reversão;
- a aplicação do estado desejado na API e numa réplica que sobe depois;
- o descarte de mensagens de governança inválidas;
- os adaptadores do Prometheus e do Docker.

O GitHub Actions (`.github/workflows/ci.yml`) tem dois jobs:

- `testes`, em `ubuntu-24.04` e `windows-latest` com Node 24: `npm ci`, `npm run prisma:gerar`, `tsc --noEmit`, `build` e `npm test`.
- `docker`, em `ubuntu-24.04`:
  - sobe tudo com `docker compose up -d --build --wait`;
  - confere `/health` e `/metrics` dos 5 serviços;
  - espera os 6 targets do Prometheus ficarem `up`;
  - confere `/api/health` do Grafana e a interface do Jaeger;
  - termina com `docker compose down -v`.

## Organização do código

O código de domínio é um só e é compartilhado pelos 5 serviços. Cada serviço tem uma entrada e uma raiz de composição próprias. A lógica depende de portas (`Metricas`, `Rastreador`, `Correlacao`, `LoggerDeServico`, `BarramentoDeMensagens`, `BarramentoDeDifusao`, `FonteDeMetricas`, `ControladorDeContainers`, `PublicadorDeConfiguracao`). Só os adaptadores importam `prom-client`, `pino` e `@opentelemetry/*`.

```
docker-compose.yml          5 serviços, 4 bancos, RabbitMQ, stack de observabilidade, rede e volumes
.env.example                Portas publicadas no host e login do Grafana
scripts/preparar.js         Cria os .env a partir dos .env.example (UTF-8 sem BOM)
observabilidade/            prometheus/, loki/, alloy/, jaeger/ e grafana/ (provisioning e os 3 dashboards em JSON)
servicos/
├── api/ profissionais/ projetos/ notificacoes/   Dockerfile, .env.example e prisma/
└── governanca/             Dockerfile e .env.example (sem banco)
src/
├── server.ts               Entrada da API
├── entradas/               Entradas de profissionais, projetos, notificações e governança
├── composicao/             Raízes de composição, configuração, observabilidade e configuração dinâmica
├── observabilidade/        Portas Metricas, Rastreador e Correlacao, instrumentação HTTP e adaptadores (prom-client, OpenTelemetry, pino)
├── configuracao-dinamica/  ConfiguracaoDinamica, ouvintes (Observer) e consumidor do estado desejado
├── governanca/             Ciclo, estado desejado, auditoria, regras (Strategy) e adaptadores (Prometheus, Docker, RabbitMQ)
├── mensageria/             BarramentoAmqp, BarramentoEmMemoria, BarramentoObservavel, RPC, filas, canais e codecs
├── profissionais/ projetos/ notificacoes/   Operações e métricas de cada serviço
├── saude/                  Verificadores e rota /health
├── strategies/             Strategy e Decorator (inclui MetricasDecorator, RastreioDecorator e estratégia forçada)
├── events/                 Observer interno da API (inclui as métricas de negócio)
└── ...                     adaptadores/, domain/, services/, orchestration/, factories/, prototypes/, visitors/, servicos-projeto/, repositories/, routes/
generated/                  Clientes Prisma gerados (fora do Git)
tests/                      unit/, integration/ e support/
docs/                       ATVII.md, ATVIII.md, ATVIV.md e ATVV.md
```

## Solução de problemas

### Docker não iniciado

`error during connect` ou `Cannot connect to the Docker daemon`: no Windows, abra o Docker Desktop e espere aparecer "Engine running". No Ubuntu, rode `sudo systemctl start docker`. Confira com `docker info`.

### Porta em uso

`Bind for 0.0.0.0:5432 failed: port is already allocated` (ou outra porta, como 3030 ou 9090): troque a porta do host no `.env` da raiz (por exemplo, `PROFISSIONAIS_DB_PORT=55432` ou `GRAFANA_PORT=3031`) e rode `docker compose up -d` de novo. Não é preciso parar o serviço que usa a porta.

### Pouca memória

Containers reiniciando sozinhos, `exit code 137` ou tudo muito lento indicam falta de memória. O stack completo precisa de cerca de 3 GB. No Docker Desktop, aumente a memória em **Settings > Resources**; com WSL2, ajuste `memory=` no `%UserProfile%\.wslconfig` e rode `wsl --shutdown`.

### WSL2 no Windows

O Docker Desktop usa o WSL2. Se ele avisar que o WSL está desatualizado, rode `wsl --update` no PowerShell como administrador e reinicie o Docker Desktop. O socket `/var/run/docker.sock` montado na governança e no Alloy funciona no Docker Desktop com WSL2, sem configuração extra.

### curl no PowerShell

No PowerShell, `curl` é um apelido para `Invoke-WebRequest`. Use `curl.exe`, como nos exemplos. No Ubuntu, use `curl`.

### Container `unhealthy` ou demorando

Na primeira subida, o RabbitMQ leva uns 20 segundos, e a API e a governança só ficam `healthy` depois dos outros serviços. Espere e rode `docker compose ps` de novo. Se continuar, veja `docker compose logs <container>`.

### Loki ou Jaeger ainda subindo

- **Loki:** logo após o `up`, ele pode responder `Ingester not ready` por uns 15 segundos; o Alloy reenvia os logs sozinho.
- **Jaeger:** os traços aparecem alguns segundos depois da requisição, porque o envio é feito em lote.
- **Grafana:** um painel "No data" logo após subir normalmente se preenche depois de 1 ou 2 coletas do Prometheus (10 segundos cada) e de algum tráfego (passo 8).

### Painel sem dados

Gere tráfego (passo 8). Os indicadores de convites, formação de equipe e receita só aparecem depois do fluxo completo dos exemplos 1 a 3.

### `env file ... not found`

Faltam os `.env` dos serviços: rode o [passo 2](#2-criar-os-arquivos-env). Quem tinha os `.env` da ATV4 precisa do `servicos/governanca/.env` e das variáveis novas (`OTEL_*`, `METRICAS_INTERVALO_S`, `COMISSAO_PLATAFORMA` e as portas do stack). Apague os `.env` antigos e rode o passo 2 de novo.

### Recomendação com poucos profissionais

O seed não foi feito ou a API ainda usa o catálogo antigo: rode o [passo 6](#6-popular-os-profissionais).

### Erro 422 "A data de entrega do projeto já passou"

Rode `npm run exemplos` de novo ou ajuste `dataEntrega` no JSON.

### Réplicas que sobraram

Veja a [limpeza de réplicas](#demonstração-com-limites-reduzidos).

### Resetar os dados

`docker compose down -v` apaga os volumes dos bancos, do RabbitMQ, do Prometheus, do Loki, do Jaeger, do Alloy e do Grafana. Depois, rode `docker compose up -d --build` e o seed de novo.

### npm ci falha no postinstall (Prisma)

O `postinstall` roda `npm run prisma:gerar`. Confira se as pastas `servicos/<nome>/prisma` existem. No Windows, feche os processos Node que estejam com `generated/` aberto (erro `EPERM`).

## Compatibilidade

Testado no **Windows 11** com Docker Desktop (WSL2) e, pelo CI, no **Ubuntu 24.04**. É compatível com Windows 10 ou superior e com Ubuntu 24.04.03 ou superior e derivadas.

- As imagens são Linux, então o comportamento dentro dos containers é o mesmo nos dois sistemas.
- O socket do Docker tem o mesmo caminho (`/var/run/docker.sock`) no Docker Desktop e no Docker Engine.
- Os scripts npm não usam sintaxe de shell específica, e o `npm run preparar` grava os `.env` sem BOM.
- O fim de linha é fixado em LF (`.gitattributes`).
- Os comandos `docker compose`, `npm` e `curl.exe`/`curl` deste README funcionam em PowerShell e em bash.

## Documentação técnica

- [docs/ATVV.md](docs/ATVV.md): observabilidade e governança; exigências da ATVV, decisões e divergências.
- [docs/ATVIV.md](docs/ATVIV.md): containers, filas e decisões da ATVIV.
- [docs/ATVIII.md](docs/ATVIII.md): Adapter, Composite e Decorator.
- [docs/ATVII.md](docs/ATVII.md): Strategy, Template Method, Observer, Visitor, Prototype e fábricas.

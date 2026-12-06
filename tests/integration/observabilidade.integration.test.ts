import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { DATA_ENTREGA } from '../support/fixtures';
import { observabilidadeDeTeste, valorDaMetrica, type ObservabilidadeDeTeste } from '../support/observabilidadeDeTeste';
import { montarMalha, type Malha } from '../support/servicosEmMemoria';

const corpoProjeto = {
  titulo: 'Sertão em Chamas',
  produtorId: 'produtor-7',
  produtorEmail: 'produtora@filmes.dev',
  genero: 'Drama',
  duracaoEstimadaMin: 95,
  orcamentoTotal: 180000,
  dataEntrega: DATA_ENTREGA.toISOString(),
  tipoCaptacao: 'FICCAO',
  localizacao: 'São Paulo',
  estrategia: 'COSSENO',
  papeis: [
    { papel: 'DIRETOR', peso: 3 },
    { papel: 'SONOPLASTA', peso: 1 },
  ],
};

const SERVICOS = ['api', 'profissionais', 'projetos', 'notificacoes'] as const;
const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const TRACEPARENT = `00-${TRACE_ID}-00f067aa0ba902b7-01`;
const CAMPOS_OBRIGATORIOS = ['timestamp', 'nivel', 'servico', 'correlacaoId', 'traceId', 'spanId', 'mensagem'];

describe('Observabilidade ponta a ponta (barramento em memória)', () => {
  let malha: Malha;
  let exportador: InMemorySpanExporter;
  let obs: Record<(typeof SERVICOS)[number], ObservabilidadeDeTeste>;

  beforeEach(async () => {
    exportador = new InMemorySpanExporter();
    obs = {
      api: observabilidadeDeTeste('api', exportador),
      profissionais: observabilidadeDeTeste('profissionais', exportador),
      projetos: observabilidadeDeTeste('projetos', exportador),
      notificacoes: observabilidadeDeTeste('notificacoes', exportador),
    };
    malha = montarMalha({ observabilidade: obs });
    await malha.iniciar();
  });

  afterEach(async () => {
    await malha.encerrar();
  });

  it('um POST na api gera um único trace com spans de api, profissionais, projetos e notificações e propaga o correlacaoId', async () => {
    const resposta = await malha.api.app.inject({
      method: 'POST',
      url: '/projetos/recomendar',
      payload: corpoProjeto,
      headers: { 'x-correlation-id': 'corr-123', traceparent: TRACEPARENT },
    });
    await malha.sincronizar();

    expect(resposta.statusCode).toBe(201);
    expect(resposta.headers['x-correlation-id']).toBe('corr-123');
    const spans = exportador.getFinishedSpans().filter((span) => span.spanContext().traceId === TRACE_ID);
    expect(spans.find((span) => span.name === 'POST /projetos/recomendar')?.parentSpanContext?.spanId).toBe('00f067aa0ba902b7');
    const servicos = new Set(spans.map((span) => span.resource.attributes['service.name']));
    expect(servicos).toEqual(new Set(SERVICOS.map((nome) => `cinebridge-${nome}`)));
    const nomes = spans.map((span) => span.name);
    expect(nomes).toEqual(expect.arrayContaining(['POST /projetos/recomendar', 'consultar consulta-projetos', 'atender consulta-projetos', 'consultar consulta-profissionais', 'atender consulta-profissionais', 'publicar eventos-recomendacoes', 'consumir eventos-recomendacoes', 'estrategia COSSENO']));

    for (const nome of SERVICOS) {
      const linhas = obs[nome].destino.linhas.filter((linha) => linha.correlacaoId === 'corr-123');
      expect(linhas.length).toBeGreaterThan(0);
      for (const linha of linhas) {
        expect(Object.keys(linha)).toEqual(expect.arrayContaining(CAMPOS_OBRIGATORIOS));
        expect(linha).toMatchObject({ servico: nome, traceId: TRACE_ID });
        expect(new Date(String(linha.timestamp)).toISOString()).toBe(linha.timestamp);
      }
    }
  });

  it('gera o correlacaoId quando falta e expõe as métricas de domínio em /metrics de cada serviço', async () => {
    const resposta = await malha.api.app.inject({ method: 'POST', url: '/projetos/recomendar', payload: corpoProjeto });
    await malha.sincronizar();
    expect(resposta.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);

    const api = await malha.api.app.inject({ method: 'GET', url: '/metrics' });
    expect(api.statusCode).toBe(200);
    expect(api.headers['content-type']).toContain('text/plain');
    expect(valorDaMetrica(api.body, 'cinebridge_recomendacoes_geradas_total', { estrategia: 'COSSENO', motivo: 'INICIAL', servico: 'api' })).toBe(1);
    expect(valorDaMetrica(api.body, 'cinebridge_recomendacao_estrategia_duracao_segundos_count', { estrategia: 'COSSENO', servico: 'api' })).toBeGreaterThan(0);
    expect(valorDaMetrica(api.body, 'cinebridge_equipe_compatibilidade_count', { estrategia: 'COSSENO' })).toBe(1);
    expect(valorDaMetrica(api.body, 'cinebridge_cache_recomendacao_consultas_total', { resultado: 'falha' })).toBeGreaterThan(0);
    expect(valorDaMetrica(api.body, 'cinebridge_http_requisicoes_total', { metodo: 'POST', rota: '/projetos/recomendar', status: '201' })).toBe(1);
    expect(valorDaMetrica(api.body, 'cinebridge_http_requisicao_duracao_segundos_count', { metodo: 'POST', rota: '/projetos/recomendar', status: '201' })).toBe(1);
    expect(valorDaMetrica(api.body, 'cinebridge_http_payload_bytes_count', { direcao: 'requisicao', rota: '/projetos/recomendar' })).toBe(1);

    const notificacoes = await malha.notificador.app.inject({ method: 'GET', url: '/metrics' });
    expect(valorDaMetrica(notificacoes.body, 'cinebridge_notificacoes_entregas_total', { canal: 'mensagem-interna', resultado: 'ok', servico: 'notificacoes' })).toBeGreaterThan(0);
    expect(valorDaMetrica(notificacoes.body, 'cinebridge_notificacoes_entregas_total', { canal: 'email', resultado: 'ok' })).toBeGreaterThan(0);

    for (const ciclo of [malha.profissionais, malha.projetos]) {
      const metricas = await ciclo.app.inject({ method: 'GET', url: '/metrics' });
      expect(metricas.body).toContain('# TYPE cinebridge_http_requisicoes_total counter');
    }
  });

  it('/health continua com o mesmo corpo e status da ATV4', async () => {
    const saude = await malha.projetos.app.inject({ method: 'GET', url: '/health' });
    expect(saude.statusCode).toBe(200);
    expect(saude.json()).toEqual({ status: 'ok', banco: 'ok', mensageria: 'ok' });
    malha.bancos.api.disponivel = false;
    const indisponivel = await malha.api.app.inject({ method: 'GET', url: '/health' });
    expect(indisponivel.statusCode).toBe(503);
    expect(indisponivel.json()).toEqual({ status: 'indisponivel', banco: 'falha', mensageria: 'ok' });
  });
});

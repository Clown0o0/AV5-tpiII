import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { Registry } from 'prom-client';
import { criarObservabilidade, observabilidadeSemExportacao } from '../../../src/composicao/observabilidade';
import { lerConfiguracaoDeObservabilidade, ErroConfiguracao } from '../../../src/composicao/configuracao';
import { CorrelacaoAssincrona } from '../../../src/observabilidade/CorrelacaoAssincrona';
import { correlacaoValida } from '../../../src/observabilidade/Correlacao';
import { DestinoEmMemoria, observabilidadeDeTeste } from '../../support/observabilidadeDeTeste';

describe('Logs JSON (pino) e correlação', () => {
  it('cada linha tem timestamp ISO, nivel, servico, correlacaoId, traceId, spanId e mensagem', () => {
    const obs = observabilidadeDeTeste('profissionais', new InMemorySpanExporter(), 'debug');
    obs.logger?.info({ extra: 1 }, 'fora de contexto');
    const span = obs.rastreador.iniciar('trabalho', { tipo: 'interno' });
    obs.correlacao.executar('corr-1', () => span.dentro(() => obs.logger?.warn({ fila: 'x' }, 'dentro do contexto')));
    span.finalizar();
    const [fora, dentro] = obs.destino.linhas;
    expect(fora).toMatchObject({ nivel: 'info', servico: 'profissionais', correlacaoId: null, traceId: null, spanId: null, mensagem: 'fora de contexto', extra: 1 });
    expect(dentro).toMatchObject({ nivel: 'warn', correlacaoId: 'corr-1', traceId: span.identificacao.traceId, spanId: span.identificacao.spanId, fila: 'x' });
    expect(new Date(String(dentro?.timestamp)).toISOString()).toBe(dentro?.timestamp);
  });

  it('respeita LOG_LEVEL e usa a saída padrão quando não há destino', () => {
    const destino = new DestinoEmMemoria();
    const obs = criarObservabilidade({ servico: 'api', nivelLog: 'warn', configuracao: { otlpEndpoint: undefined, amostragem: 1 }, destinoDosLogs: destino });
    obs.logger?.info({}, 'ignorado');
    obs.logger?.error({}, 'registrado');
    expect(destino.linhas.map((linha) => linha.mensagem)).toEqual(['registrado']);
    expect(criarObservabilidade({ servico: 'api', nivelLog: 'silent', configuracao: { otlpEndpoint: undefined, amostragem: 1 } }).logger?.level).toBe('silent');
  });

  it('exportador OTLP inacessível não gera erro nem trava o encerramento', async () => {
    const obs = criarObservabilidade({ servico: 'api', nivelLog: 'silent', configuracao: { otlpEndpoint: 'http://127.0.0.1:9/', amostragem: 1 } });
    obs.rastreador.iniciar('perdido', { tipo: 'interno' }).finalizar();
    const inicio = Date.now();
    await expect(obs.rastreador.encerrar()).resolves.toBeUndefined();
    expect(Date.now() - inicio).toBeLessThan(5000);
    await observabilidadeSemExportacao('x').rastreador.encerrar();
  });

  it('correlacaoId: aceita formato seguro, gera UUID e isola contextos', async () => {
    const correlacao = new CorrelacaoAssincrona();
    expect(correlacaoValida('abc-123_x.y:z')).toBe('abc-123_x.y:z');
    expect(correlacaoValida('com espaço')).toBeUndefined();
    expect(correlacaoValida(['a'])).toBeUndefined();
    expect(correlacao.gerar()).toMatch(/^[0-9a-f-]{36}$/);
    expect(await correlacao.executar('a', async () => correlacao.atual())).toBe('a');
    expect(correlacao.atual()).toBeUndefined();
  });

  it('lê as variáveis de observabilidade com padrões e validação', () => {
    expect(lerConfiguracaoDeObservabilidade({})).toEqual({ otlpEndpoint: undefined, amostragem: 1, metricasIntervaloMs: 15000, comissaoPlataforma: 0.05 });
    expect(
      lerConfiguracaoDeObservabilidade({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://jaeger:4318', OTEL_TRACES_SAMPLER_ARG: '0.25', METRICAS_INTERVALO_S: '5', COMISSAO_PLATAFORMA: '0.1' }),
    ).toEqual({ otlpEndpoint: 'http://jaeger:4318', amostragem: 0.25, metricasIntervaloMs: 5000, comissaoPlataforma: 0.1 });
    expect(() => lerConfiguracaoDeObservabilidade({ OTEL_EXPORTER_OTLP_ENDPOINT: 'jaeger', OTEL_TRACES_SAMPLER_ARG: '2', COMISSAO_PLATAFORMA: 'x' })).toThrow(ErroConfiguracao);
    expect(new Registry()).toBeDefined();
  });
});

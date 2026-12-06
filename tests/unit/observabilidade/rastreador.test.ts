import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { RastreadorOpenTelemetry } from '../../../src/observabilidade/adaptadores/RastreadorOpenTelemetry';
import { rastrear, rastrearSincrono } from '../../../src/observabilidade/rastrear';

function montar(amostragem = 1) {
  const exportador = new InMemorySpanExporter();
  const rastreador = new RastreadorOpenTelemetry({ servico: 'cinebridge-teste', amostragem, processadores: [new SimpleSpanProcessor(exportador)] });
  return { exportador, rastreador };
}

describe('RastreadorOpenTelemetry', () => {
  it('spans aninhados compartilham o traceId e propagam traceparent W3C', async () => {
    const { exportador, rastreador } = montar();
    expect(rastreador.atual()).toBeUndefined();
    let cabecalhos: Readonly<Record<string, string>> = {};
    await rastrear(rastreador, 'pai', { tipo: 'servidor' }, async () => {
      const pai = rastreador.atual();
      rastrearSincrono(rastreador, 'filho', { tipo: 'interno', atributos: { chave: 'valor' } }, () => {
        expect(rastreador.atual()?.traceId).toBe(pai?.traceId);
        cabecalhos = rastreador.propagar();
      });
    });
    const [filho, pai] = exportador.getFinishedSpans();
    expect(filho?.parentSpanContext?.spanId).toBe(pai?.spanContext().spanId);
    expect(filho?.attributes).toEqual({ chave: 'valor' });
    expect(cabecalhos.traceparent).toBe(`00-${filho?.spanContext().traceId}-${filho?.spanContext().spanId}-01`);
    expect(rastreador.propagar()).toEqual({});
  });

  it('continua o trace a partir dos cabeçalhos de origem e marca falhas', async () => {
    const { exportador, rastreador } = montar();
    const origem = { traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01' };
    await expect(rastrear(rastreador, 'consumir', { tipo: 'consumidor', origem }, async () => Promise.reject(new Error('quebrou')))).rejects.toThrow('quebrou');
    expect(() => rastrearSincrono(rastreador, 'sync', { tipo: 'interno' }, () => {
      throw 'texto';
    })).toThrow();
    const span = rastreador.iniciar('manual', { tipo: 'produtor' });
    span.atribuir({ n: 1 });
    span.finalizar();
    const [consumir, sincrono] = exportador.getFinishedSpans();
    expect(consumir?.spanContext().traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(consumir?.status).toEqual({ code: 2, message: 'quebrou' });
    expect(sincrono?.status).toEqual({ code: 2, message: 'texto' });
  });

  it('a amostragem é ajustável em tempo de execução sem perder os ids nos logs', () => {
    const { exportador, rastreador } = montar(0);
    expect(rastreador.amostragem).toBe(0);
    const naoAmostrado = rastreador.iniciar('descartado', { tipo: 'interno' });
    naoAmostrado.dentro(() => expect(rastreador.atual()?.traceId).toMatch(/^[0-9a-f]{32}$/));
    naoAmostrado.finalizar();
    rastreador.definirAmostragem(1);
    rastreador.iniciar('registrado', { tipo: 'interno' }).finalizar();
    expect(rastreador.amostragem).toBe(1);
    expect(exportador.getFinishedSpans().map((span) => span.name)).toEqual(['registrado']);
  });

  it('encerrar sem exportador resolve', async () => {
    await expect(montar().rastreador.encerrar()).resolves.toBeUndefined();
  });
});

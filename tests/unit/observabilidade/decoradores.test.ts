import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { Registry } from 'prom-client';
import { RastreadorOpenTelemetry } from '../../../src/observabilidade/adaptadores/RastreadorOpenTelemetry';
import { MetricasPrometheus } from '../../../src/observabilidade/adaptadores/MetricasPrometheus';
import { CossenoStrategy } from '../../../src/strategies/CossenoStrategy';
import { CacheDecorator } from '../../../src/strategies/decoradores/CacheDecorator';
import { MetricasDecorator } from '../../../src/strategies/decoradores/MetricasDecorator';
import { RastreioDecorator } from '../../../src/strategies/decoradores/RastreioDecorator';
import type { ContextoEstrategia } from '../../../src/strategies/RecomendacaoStrategy';
import { criarProjeto, elencoCompleto } from '../../support/fixtures';
import { valorDaMetrica } from '../../support/observabilidadeDeTeste';

function contexto(): { candidatos: ReturnType<typeof elencoCompleto>; contexto: ContextoEstrategia } {
  const candidatos = elencoCompleto();
  const projeto = criarProjeto();
  return { candidatos, contexto: { projeto, papel: 'DIRETOR', perfilDesejado: projeto.perfilDesejado('DIRETOR'), orcamentoPapel: 100000, universo: candidatos } };
}

describe('MetricasDecorator, RastreioDecorator e contagem do cache', () => {
  it('MetricasDecorator mede por estratégia sem alterar o ranking do recomendador base', async () => {
    const metricas = new MetricasPrometheus({ registro: new Registry(), servico: 'api', coletarPadrao: false });
    const duracao = metricas.histograma({ nome: 'cinebridge_estrategia_segundos', ajuda: 'x', rotulos: ['estrategia'] });
    const base = new CossenoStrategy();
    const { candidatos, contexto: ctx } = contexto();
    let tempo = 0;
    const decorado = new MetricasDecorator(base, duracao, () => (tempo += 250));
    expect(decorado.recomendar(candidatos, ctx)).toEqual(base.recomendar(candidatos, ctx));
    expect(new MetricasDecorator(base, duracao).recomendar(candidatos, ctx)).toEqual(base.recomendar(candidatos, ctx));
    const corpo = await metricas.exportar();
    expect(valorDaMetrica(corpo, 'cinebridge_estrategia_segundos_count', { estrategia: 'COSSENO' })).toBe(2);
    expect(valorDaMetrica(corpo, 'cinebridge_estrategia_segundos_bucket', { estrategia: 'COSSENO', le: '0.25' })).toBe(2);
  });

  it('RastreioDecorator cria um span por execução da estratégia sem alterar o resultado', () => {
    const exportador = new InMemorySpanExporter();
    const rastreador = new RastreadorOpenTelemetry({ servico: 'cinebridge-api', amostragem: 1, processadores: [new SimpleSpanProcessor(exportador)] });
    const base = new CossenoStrategy();
    const { candidatos, contexto: ctx } = contexto();
    expect(new RastreioDecorator(base, rastreador).recomendar(candidatos, ctx)).toEqual(base.recomendar(candidatos, ctx));
    expect(exportador.getFinishedSpans()[0]).toMatchObject({ name: 'estrategia COSSENO', attributes: { 'cinebridge.estrategia': 'COSSENO', 'cinebridge.papel': 'DIRETOR' } });
  });

  it('CacheDecorator informa acerto e falha a cada consulta', () => {
    const consultas: boolean[] = [];
    const cache = new CacheDecorator(new CossenoStrategy(), { registrarConsulta: (acerto) => consultas.push(acerto) });
    const { candidatos, contexto: ctx } = contexto();
    cache.recomendar(candidatos, ctx);
    cache.recomendar(candidatos, ctx);
    expect(consultas).toEqual([false, true]);
  });
});

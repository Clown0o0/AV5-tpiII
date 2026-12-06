import { Registry } from 'prom-client';
import { MetricasPrometheus } from '../../../src/observabilidade/adaptadores/MetricasPrometheus';
import { valorDaMetrica } from '../../support/observabilidadeDeTeste';

describe('MetricasPrometheus (prom-client com Registry injetado)', () => {
  it('expõe contador, histograma e medidor no formato Prometheus com o rótulo servico', async () => {
    const metricas = new MetricasPrometheus({ registro: new Registry(), servico: 'api', coletarPadrao: false });
    const contador = metricas.contador({ nome: 'cinebridge_teste_total', ajuda: 'teste', rotulos: ['tipo'] });
    const semRotulo = metricas.contador({ nome: 'cinebridge_simples_total', ajuda: 'simples' });
    const histograma = metricas.histograma({ nome: 'cinebridge_teste_segundos', ajuda: 'duração', rotulos: ['estrategia'], faixas: [0.1, 1] });
    const padrao = metricas.histograma({ nome: 'cinebridge_padrao_segundos', ajuda: 'faixas padrão' });
    const medidor = metricas.medidor({ nome: 'cinebridge_teste_atual', ajuda: 'atual', rotulos: ['genero'] });
    contador.incrementar({ tipo: 'a' });
    contador.incrementar({ tipo: 'a' }, 2);
    semRotulo.incrementar();
    histograma.observar(0.5, { estrategia: 'COSSENO' });
    padrao.observar(3);
    medidor.definir(7, { genero: 'drama' });

    const corpo = await metricas.exportar();
    expect(metricas.tipoDeConteudo).toContain('text/plain');
    expect(corpo).toContain('# HELP cinebridge_teste_total teste');
    expect(corpo).toContain('# TYPE cinebridge_teste_segundos histogram');
    expect(valorDaMetrica(corpo, 'cinebridge_teste_total', { tipo: 'a', servico: 'api' })).toBe(3);
    expect(valorDaMetrica(corpo, 'cinebridge_simples_total', { servico: 'api' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_teste_segundos_bucket', { le: '1', estrategia: 'COSSENO' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_padrao_segundos_count')).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_teste_atual', { genero: 'drama' })).toBe(7);
    medidor.zerar();
    expect(valorDaMetrica(await metricas.exportar(), 'cinebridge_teste_atual', { genero: 'drama' })).toBeUndefined();
  });

  it('coleta por padrão as métricas do processo (CPU e memória) com o rótulo servico', async () => {
    const corpo = await new MetricasPrometheus({ registro: new Registry(), servico: 'projetos' }).exportar();
    expect(valorDaMetrica(corpo, 'process_cpu_seconds_total', { servico: 'projetos' })).toBeGreaterThanOrEqual(0);
    expect(valorDaMetrica(corpo, 'nodejs_heap_size_used_bytes', { servico: 'projetos' })).toBeGreaterThan(0);
    expect(valorDaMetrica(corpo, 'process_resident_memory_bytes', { servico: 'projetos' })).toBeGreaterThan(0);
  });
});

import { Registry } from 'prom-client';
import { lerConfiguracaoDaGovernanca } from '../../../src/composicao/configuracaoDaGovernanca';
import { ErroConfiguracao } from '../../../src/composicao/configuracao';
import { CicloDeGovernanca } from '../../../src/governanca/CicloDeGovernanca';
import { EstadoDesejadoDosServicos, semCampos } from '../../../src/governanca/EstadoDesejadoDosServicos';
import { JanelaSustentada } from '../../../src/governanca/JanelaSustentada';
import type { PublicadorDeConfiguracao } from '../../../src/governanca/PublicadorDeConfiguracao';
import { MetricasPrometheus } from '../../../src/observabilidade/adaptadores/MetricasPrometheus';

describe('CicloDeGovernanca', () => {
  it('avalia todas as regras, isola falhas e republica o estado desejado de cada serviço a cada ciclo', async () => {
    const estado = new EstadoDesejadoDosServicos();
    const publicados: Array<[string, unknown]> = [];
    let falharPublicacao = true;
    const publicador: PublicadorDeConfiguracao = {
      publicar: async (servico, desejado) => {
        if (falharPublicacao && servico === 'projetos') throw new Error('mq fora');
        publicados.push([servico, desejado]);
      },
    };
    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const metricas = new MetricasPrometheus({ registro: new Registry(), servico: 'governanca', coletarPadrao: false });
    const ciclo = new CicloDeGovernanca({
      regras: [
        { nome: 'quebrada', avaliar: async () => Promise.reject(new Error('prometheus fora')) },
        { nome: 'ok', avaliar: async () => estado.alterar('api', (atual) => ({ ...atual, compressaoNivel: 2 })) },
      ],
      estado,
      publicador,
      logger,
      intervaloMs: 60_000,
      relogio: () => 0,
      ciclos: metricas.contador({ nome: 'ciclos_total', ajuda: 'x' }),
    });
    ciclo.iniciar();
    await ciclo.executar();
    falharPublicacao = false;
    await ciclo.executar();
    await ciclo.parar();
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ regra: 'quebrada' }), 'regra de governança não pôde ser avaliada');
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ servico: 'projetos' }), 'estado desejado não publicado');
    expect(publicados.slice(-4)).toEqual([['api', { compressaoNivel: 2 }], ['profissionais', {}], ['projetos', {}], ['notificacoes', {}]]);
    expect(await metricas.exportar()).toContain('ciclos_total{servico="governanca"} 2');
  });

  it('JanelaSustentada e semCampos', () => {
    const janela = new JanelaSustentada(10);
    expect(janela.observar(true, 0)).toBe(false);
    expect(janela.observar(true, 10)).toBe(true);
    expect(janela.observar(false, 11)).toBe(false);
    expect(new JanelaSustentada(0).observar(true, 5)).toBe(true);
    expect(semCampos({ amostragem: 0.1, nivelLog: 'warn', cacheTtlMs: 1 }, ['amostragem', 'nivelLog'])).toEqual({ cacheTtlMs: 1 });
  });
});

describe('Configuração da governança', () => {
  it('padrões iguais ao enunciado e limites reduzíveis por variável', () => {
    const padrao = lerConfiguracaoDaGovernanca({});
    expect(padrao).toMatchObject({
      porta: 3004,
      prometheusUrl: 'http://prometheus:9090',
      dockerSocket: '/var/run/docker.sock',
      intervaloMs: 30000,
      latencia: { limiteS: 2, janelaMs: 300000, estrategia: 'ORCAMENTO_REDUZIDO', fatorDeRetorno: 0.5 },
      cache: { acertoMinimo: 0.3, acertoMaximo: 0.8, cooldownMs: 300000 },
      replicas: { cpuAlta: 0.7, cpuBaixa: 0.3, janelaMs: 600000, maximoDeReplicas: 3 },
      volume: { limiteBytes: 5120 * 1024 * 1024, volumes: ['loki-dados', 'jaeger-dados', 'prometheus-dados'], amostragemReduzida: 0.1, nivelReduzido: 'warn' },
    });
    const reduzida = lerConfiguracaoDaGovernanca({ GOVERNANCA_LATENCIA_LIMITE_S: '0.01', GOVERNANCA_LATENCIA_JANELA_S: '0', GOVERNANCA_CPU_JANELA_S: '0', GOVERNANCA_VOLUMES: ' a , ,b ' });
    expect(reduzida.latencia).toMatchObject({ limiteS: 0.01, janelaMs: 0 });
    expect(reduzida.volume.volumes).toEqual(['a', 'b']);
    expect(() => lerConfiguracaoDaGovernanca({ GOVERNANCA_INTERVALO_S: '0', PROMETHEUS_URL: 'prometheus' })).toThrow(ErroConfiguracao);
  });
});

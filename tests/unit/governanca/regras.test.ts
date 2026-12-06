import { Registry } from 'prom-client';
import { AuditoriaDeGovernanca } from '../../../src/governanca/AuditoriaDeGovernanca';
import { EstadoDesejadoDosServicos } from '../../../src/governanca/EstadoDesejadoDosServicos';
import { CONSULTA_DE_ACERTO_DO_CACHE, RegraDeCache } from '../../../src/governanca/regras/RegraDeCache';
import { CONSULTA_DE_LATENCIA, RegraDeLatencia } from '../../../src/governanca/regras/RegraDeLatencia';
import { CONSULTA_DE_CPU, RegraDeReplicas } from '../../../src/governanca/regras/RegraDeReplicas';
import { RegraDeVolume } from '../../../src/governanca/regras/RegraDeVolume';
import { MetricasPrometheus } from '../../../src/observabilidade/adaptadores/MetricasPrometheus';
import { ControladorFalso, FonteDeMetricasFalsa } from '../../support/governancaFalsa';
import { valorDaMetrica } from '../../support/observabilidadeDeTeste';

const MINUTO = 60_000;

function montar() {
  const metricas = new MetricasPrometheus({ registro: new Registry(), servico: 'governanca', coletarPadrao: false });
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const auditoria = new AuditoriaDeGovernanca(logger, metricas);
  return { metricas, logger, auditoria, fonte: new FonteDeMetricasFalsa(), estado: new EstadoDesejadoDosServicos(), controlador: new ControladorFalso() };
}

function auditorias(logger: { warn: jest.Mock }): unknown[] {
  return logger.warn.mock.calls.map((chamada) => chamada[0]);
}

describe('Regra 1: latência do recomendador', () => {
  it('força ORCAMENTO_REDUZIDO só depois da janela e volta abaixo de 50% do limite pela mesma janela', async () => {
    const { fonte, estado, auditoria, logger, metricas } = montar();
    const regra = new RegraDeLatencia(fonte, estado, auditoria, { limiteS: 2, janelaMs: 5 * MINUTO, estrategia: 'ORCAMENTO_REDUZIDO', fatorDeRetorno: 0.5 });
    fonte.definir(CONSULTA_DE_LATENCIA, 2.5);
    await regra.avaliar(0);
    await regra.avaliar(4 * MINUTO);
    expect(estado.obter('api').estrategiaForcada).toBeUndefined();
    await regra.avaliar(5 * MINUTO);
    expect(estado.obter('api').estrategiaForcada).toBe('ORCAMENTO_REDUZIDO');
    expect(auditorias(logger)).toContainEqual(expect.objectContaining({ auditoria: true, regra: 'latencia-recomendador', observado: 2.5, limite: 2, decisao: 'forcar-estrategia', antes: null, depois: 'ORCAMENTO_REDUZIDO' }));

    fonte.definir(CONSULTA_DE_LATENCIA, 1.5);
    await regra.avaliar(6 * MINUTO);
    await regra.avaliar(20 * MINUTO);
    expect(estado.obter('api').estrategiaForcada).toBe('ORCAMENTO_REDUZIDO');
    fonte.definir(CONSULTA_DE_LATENCIA, Number.NaN);
    await regra.avaliar(21 * MINUTO);
    await regra.avaliar(26 * MINUTO);
    expect(estado.obter('api')).toEqual({});
    expect(valorDaMetrica(await metricas.exportar(), 'cinebridge_governanca_acoes_total', { decisao: 'restaurar-estrategia' })).toBe(1);
  });

  it('uma queda no meio da janela reinicia a contagem', async () => {
    const { fonte, estado, auditoria } = montar();
    const regra = new RegraDeLatencia(fonte, estado, auditoria, { limiteS: 2, janelaMs: 5 * MINUTO, estrategia: 'ORCAMENTO_REDUZIDO', fatorDeRetorno: 0.5 });
    fonte.definir(CONSULTA_DE_LATENCIA, 3);
    await regra.avaliar(0);
    fonte.definir(CONSULTA_DE_LATENCIA, 0.1);
    await regra.avaliar(3 * MINUTO);
    fonte.definir(CONSULTA_DE_LATENCIA, 3);
    await regra.avaliar(4 * MINUTO);
    await regra.avaliar(8 * MINUTO);
    expect(estado.obter('api').estrategiaForcada).toBeUndefined();
  });
});

describe('Regra 2: taxa de acerto do cache', () => {
  const opcoes = { acertoMinimo: 0.3, acertoMaximo: 0.8, ttlBaseMs: 60000, ttlPassoMs: 30000, ttlMinimoMs: 30000, ttlMaximoMs: 120000, tamanhoBase: 256, tamanhoPasso: 256, tamanhoMaximo: 512, cooldownMs: MINUTO };

  it('aumenta TTL e tamanho abaixo de 30% respeitando tetos e cooldown; reduz o TTL acima de 80% até o piso', async () => {
    const { fonte, estado, auditoria, logger } = montar();
    const regra = new RegraDeCache(fonte, estado, auditoria, opcoes);
    await regra.avaliar(0);
    expect(estado.obter('api')).toEqual({});
    fonte.definir(CONSULTA_DE_ACERTO_DO_CACHE, 0.1);
    await regra.avaliar(0);
    expect(estado.obter('api')).toEqual({ cacheTtlMs: 90000, cacheTamanho: 512 });
    await regra.avaliar(30_000);
    expect(estado.obter('api')).toEqual({ cacheTtlMs: 90000, cacheTamanho: 512 });
    await regra.avaliar(MINUTO);
    await regra.avaliar(3 * MINUTO);
    expect(estado.obter('api')).toEqual({ cacheTtlMs: 120000, cacheTamanho: 512 });
    fonte.definir(CONSULTA_DE_ACERTO_DO_CACHE, 0.95);
    for (const minuto of [5, 7, 9, 11]) await regra.avaliar(minuto * MINUTO);
    expect(estado.obter('api')).toEqual({ cacheTtlMs: 30000, cacheTamanho: 512 });
    expect(auditorias(logger)).toContainEqual(expect.objectContaining({ decisao: 'reduzir-ttl', antes: 'ttlMs=60000;tamanho=512', depois: 'ttlMs=30000;tamanho=512' }));
    fonte.definir(CONSULTA_DE_ACERTO_DO_CACHE, 0.5);
    await regra.avaliar(20 * MINUTO);
    expect(estado.obter('api')).toEqual({ cacheTtlMs: 30000, cacheTamanho: 512 });
  });
});

describe('Regra 3: réplicas por CPU', () => {
  const opcoes = { cpuAlta: 0.7, cpuBaixa: 0.3, janelaMs: 10 * MINUTO, maximoDeReplicas: 2, cooldownMs: 2 * MINUTO };

  it('cria réplica após a janela, respeita o teto e o cooldown e encerra só as réplicas quando a CPU cai', async () => {
    const { fonte, controlador, auditoria, logger, metricas } = montar();
    const replicas = metricas.medidor({ nome: 'replicas', ajuda: 'x', rotulos: ['servico_alvo'] });
    const regra = new RegraDeReplicas(fonte, controlador, auditoria, replicas, opcoes);
    controlador.base('api');
    controlador.base('projetos');
    fonte.definir(CONSULTA_DE_CPU, ['api', 0.9], ['projetos', 0.5]);
    await regra.avaliar(0);
    await regra.avaliar(9 * MINUTO);
    expect(controlador.replicas('api')).toEqual([]);
    await regra.avaliar(10 * MINUTO);
    expect(controlador.replicas('api')).toEqual(['cinebridge-api-r1']);
    await regra.avaliar(11 * MINUTO);
    expect(controlador.replicas('api')).toHaveLength(1);
    await regra.avaliar(12 * MINUTO);
    await regra.avaliar(14 * MINUTO);
    await regra.avaliar(16 * MINUTO);
    expect(controlador.replicas('api')).toEqual(['cinebridge-api-r1', 'cinebridge-api-r2']);
    expect(controlador.replicas('projetos')).toEqual([]);
    expect(valorDaMetrica(await metricas.exportar(), 'replicas', { servico_alvo: 'api' })).toBe(2);

    fonte.definir(CONSULTA_DE_CPU, ['api', 0.1]);
    await regra.avaliar(17 * MINUTO);
    await regra.avaliar(27 * MINUTO);
    expect(controlador.removidos).toEqual(['cinebridge-api-r1', 'cinebridge-api-r2']);
    expect(controlador.containers.map((container) => container.nome)).toEqual(['cinebridge-api', 'cinebridge-projetos']);
    expect(auditorias(logger)).toContainEqual(expect.objectContaining({ decisao: 'remover-replicas', antes: 2, depois: 0 }));
  });

  it('no encerramento remove todas as réplicas que criou', async () => {
    const { fonte, controlador, auditoria, logger, metricas } = montar();
    const regra = new RegraDeReplicas(fonte, controlador, auditoria, metricas.medidor({ nome: 'r', ajuda: 'x', rotulos: ['servico_alvo'] }), { ...opcoes, janelaMs: 0 });
    await regra.removerTodas();
    expect(logger.warn).not.toHaveBeenCalled();
    const base = controlador.base('api');
    await controlador.criarReplica(base, 'cinebridge-api-r1');
    await regra.removerTodas();
    expect(controlador.removidos).toEqual(['cinebridge-api-r1']);
    expect(auditorias(logger)).toContainEqual(expect.objectContaining({ decisao: 'remover-replicas-no-encerramento', antes: 1 }));
  });

  it('sem métrica de CPU reinicia as janelas e não age', async () => {
    const { fonte, controlador, auditoria, metricas } = montar();
    const regra = new RegraDeReplicas(fonte, controlador, auditoria, metricas.medidor({ nome: 'r', ajuda: 'x', rotulos: ['servico_alvo'] }), { ...opcoes, janelaMs: 0 });
    controlador.base('api');
    await regra.avaliar(0);
    fonte.definir(CONSULTA_DE_CPU, ['api', Number.NaN]);
    await regra.avaliar(MINUTO);
    expect(controlador.containers).toHaveLength(1);
  });
});

describe('Regra 4: volume do stack de observabilidade', () => {
  it('reduz amostragem e eleva o nível de log acima do limite e restaura abaixo de 70%', async () => {
    const { controlador, estado, auditoria, logger } = montar();
    const regra = new RegraDeVolume(controlador, estado, auditoria, {
      limiteBytes: 100 * 1024 * 1024,
      volumes: ['loki-dados', 'jaeger-dados'],
      amostragemReduzida: 0.1,
      nivelReduzido: 'warn',
      fatorDeRestauracao: 0.7,
    });
    controlador.volumes = [
      { nome: 'cinebridge_loki-dados', bytes: 80 * 1024 * 1024 },
      { nome: 'jaeger-dados', bytes: 30 * 1024 * 1024 },
      { nome: 'cinebridge_projetos-dados', bytes: 900 * 1024 * 1024 },
    ];
    await regra.avaliar();
    for (const servico of estado.servicos()) expect(estado.obter(servico)).toEqual({ amostragem: 0.1, nivelLog: 'warn' });
    controlador.volumes = [{ nome: 'cinebridge_loki-dados', bytes: 75 * 1024 * 1024 }];
    await regra.avaliar();
    expect(estado.obter('api')).toEqual({ amostragem: 0.1, nivelLog: 'warn' });
    controlador.volumes = [{ nome: 'cinebridge_loki-dados', bytes: -1 }];
    await regra.avaliar();
    expect(estado.obter('notificacoes')).toEqual({});
    expect(auditorias(logger).map((registro) => (registro as { decisao: string }).decisao)).toEqual(['reduzir-telemetria', 'restaurar-telemetria']);
  });
});

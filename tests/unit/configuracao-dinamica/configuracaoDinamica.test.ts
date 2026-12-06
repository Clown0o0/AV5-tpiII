import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { montarConfiguracaoDinamica, valoresBase, AJUSTES_PADRAO } from '../../../src/composicao/configuracaoDinamica';
import { ErroValidacao } from '../../../src/domain/errors';
import { estadoDesejadoDeJson, estadoDesejadoParaJson } from '../../../src/mensageria/codecs/estadoDesejadoJson';
import { AjustadorDeNivelDosLoggers } from '../../../src/observabilidade/AjustadorDeNivelDosLoggers';
import { CatalogoComEstrategiaForcada } from '../../../src/strategies/CatalogoComEstrategiaForcada';
import { CacheDecorator } from '../../../src/strategies/decoradores/CacheDecorator';
import { CompressaoDecorator } from '../../../src/strategies/decoradores/CompressaoDecorator';
import { PoliticaDeDecoradores } from '../../../src/strategies/decoradores/PoliticaDeDecoradores';
import { CossenoStrategy } from '../../../src/strategies/CossenoStrategy';
import type { ContextoEstrategia } from '../../../src/strategies/RecomendacaoStrategy';
import { RegistroEstrategias } from '../../../src/strategies/RegistroEstrategias';
import { criarProjeto, elencoCompleto } from '../../support/fixtures';
import { observabilidadeDeTeste, valorDaMetrica } from '../../support/observabilidadeDeTeste';

function cenario() {
  const candidatos = elencoCompleto();
  const projeto = criarProjeto();
  const contexto: ContextoEstrategia = { projeto, papel: 'DIRETOR', perfilDesejado: projeto.perfilDesejado('DIRETOR'), orcamentoPapel: 100000, universo: candidatos };
  return { candidatos, contexto };
}

describe('ConfiguracaoDinamica e ouvintes', () => {
  it('aplica o estado desejado de forma idempotente, ajusta log, amostragem, pilha de cache e métricas; ausente volta ao padrão', async () => {
    const obs = observabilidadeDeTeste('api', new InMemorySpanExporter());
    const politica = new PoliticaDeDecoradores(['cache', 'auditoria']);
    const logger = obs.logger;
    if (!logger) throw new Error('sem logger');
    const configuracao = montarConfiguracaoDinamica(valoresBase(AJUSTES_PADRAO, true), obs, logger, { politica, pilhaBase: ['cache', 'auditoria'] });

    const estado = { estrategiaForcada: 'ORCAMENTO_REDUZIDO', cacheLigado: false, cacheTtlMs: 90000, cacheTamanho: 512, compressaoNivel: 2, nivelLog: 'warn', amostragem: 0.1 } as const;
    expect(configuracao.aplicar(estado)).toHaveLength(7);
    expect(configuracao.aplicar(estado)).toEqual([]);
    expect(politica.pilhaPara('qualquer')).toEqual(['auditoria']);
    expect(logger.level).toBe('warn');
    expect(obs.rastreador.amostragem).toBe(0.1);
    expect([configuracao.estrategiaForcada(), configuracao.ttlMs(), configuracao.tamanhoMaximo(), configuracao.nivelDeCompressao()]).toEqual(['ORCAMENTO_REDUZIDO', 90000, 512, 2]);
    expect(obs.destino.linhas).toContainEqual(expect.objectContaining({ auditoria: true, configuracao: 'estrategiaForcada', antes: null, depois: 'ORCAMENTO_REDUZIDO' }));

    const corpo = await obs.metricas.exportar();
    expect(valorDaMetrica(corpo, 'cinebridge_config_estrategia_forcada', { estrategia: 'ORCAMENTO_REDUZIDO' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_config_estrategia_forcada', { estrategia: 'NENHUMA' })).toBe(0);
    expect(valorDaMetrica(corpo, 'cinebridge_config_cache_ligado')).toBe(0);
    expect(valorDaMetrica(corpo, 'cinebridge_config_cache_ttl_segundos')).toBe(90);
    expect(valorDaMetrica(corpo, 'cinebridge_config_cache_tamanho')).toBe(512);
    expect(valorDaMetrica(corpo, 'cinebridge_config_compressao_nivel')).toBe(2);
    expect(valorDaMetrica(corpo, 'cinebridge_config_amostragem_tracos')).toBe(0.1);
    expect(valorDaMetrica(corpo, 'cinebridge_config_nivel_log', { nivel: 'warn' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_config_alteracoes_total', { tipo: 'cacheTtlMs' })).toBe(1);

    configuracao.aplicar({});
    expect(configuracao.valores).toEqual(valoresBase(AJUSTES_PADRAO, true));
    expect(politica.pilhaPara('qualquer')).toEqual(['cache', 'auditoria']);
    expect(logger.level).toBe('info');
  });

  it('serviços sem pilha de cache e loggers ajustados juntos', () => {
    const obs = observabilidadeDeTeste('projetos', new InMemorySpanExporter());
    const logger = obs.logger;
    if (!logger) throw new Error('sem logger');
    const configuracao = montarConfiguracaoDinamica(valoresBase({ nivelLog: 'debug', amostragem: 1 }, false), { ...obs, logger: undefined }, logger);
    configuracao.aplicar({ nivelLog: 'error' });
    expect(logger.level).toBe('error');
    const loggers = [{ level: 'info' }, { level: 'debug' }];
    new AjustadorDeNivelDosLoggers(loggers).definir('warn');
    expect(loggers).toEqual([{ level: 'warn' }, { level: 'warn' }]);
  });

  it('estratégia forçada, TTL/tamanho mutáveis do cache e níveis de compressão', () => {
    const { candidatos, contexto } = cenario();
    let forcada: 'ORCAMENTO_REDUZIDO' | null = null;
    const catalogo = new CatalogoComEstrategiaForcada(RegistroEstrategias.padrao(), { estrategiaForcada: () => forcada });
    expect(catalogo.obter('COSSENO').tipo).toBe('COSSENO');
    forcada = 'ORCAMENTO_REDUZIDO';
    expect(catalogo.obter('COSSENO').tipo).toBe('ORCAMENTO_REDUZIDO');
    expect(catalogo.tipos()).toHaveLength(3);

    let agora = 0;
    let ttl = 1000;
    let tamanho = 1;
    const consultas: boolean[] = [];
    const cache = new CacheDecorator(new CossenoStrategy(), { relogio: () => agora, registrarConsulta: (acerto) => consultas.push(acerto), parametros: { ttlMs: () => ttl, tamanhoMaximo: () => tamanho } });
    cache.recomendar(candidatos, contexto);
    agora = 500;
    cache.recomendar(candidatos, contexto);
    ttl = 100;
    agora = 2000;
    cache.recomendar(candidatos, contexto);
    agora = 2050;
    cache.recomendar(candidatos, contexto);
    tamanho = 0;
    agora = 9000;
    cache.recomendar(candidatos, contexto);
    expect(consultas).toEqual([false, true, false, true, false]);

    let nivel = 0;
    const base = new CossenoStrategy().recomendar(candidatos, contexto);
    const compressao = new CompressaoDecorator(new CossenoStrategy(), () => nivel);
    expect(compressao.recomendar(candidatos, contexto)).toEqual(base);
    nivel = 1;
    expect(compressao.recomendar(candidatos, contexto).every((c) => Object.keys(c.detalhes).length === 0)).toBe(true);
    nivel = 2;
    expect(compressao.recomendar(candidatos, contexto).map((c) => c.score)).toEqual(base.map((c) => Math.round(c.score * 100) / 100));
  });
});

describe('Codec do estado desejado', () => {
  it('ida e volta e validação com ErroValidacao', () => {
    const mensagem = estadoDesejadoParaJson('api', { estrategiaForcada: null, cacheTtlMs: 1 }, new Date('2026-01-01T00:00:00Z'));
    expect(mensagem).toEqual({ tipo: 'estado-desejado', servico: 'api', emitidoEm: '2026-01-01T00:00:00.000Z', estado: { estrategiaForcada: null, cacheTtlMs: 1 } });
    expect(estadoDesejadoDeJson(JSON.parse(JSON.stringify(mensagem)))).toEqual({ estrategiaForcada: null, cacheTtlMs: 1 });
    const completo = { estrategiaForcada: 'COSSENO', cacheLigado: true, cacheTtlMs: 0, cacheTamanho: 10, compressaoNivel: 0, nivelLog: 'debug', amostragem: 0.5 };
    expect(estadoDesejadoDeJson({ tipo: 'estado-desejado', estado: completo })).toEqual(completo);
    const invalidos: unknown[] = [
      null,
      [],
      { tipo: 'outro', estado: {} },
      { tipo: 'estado-desejado', estado: 'x' },
      { tipo: 'estado-desejado', estado: { desconhecido: 1 } },
      { tipo: 'estado-desejado', estado: { estrategiaForcada: 'MAGICA' } },
      { tipo: 'estado-desejado', estado: { cacheLigado: 'sim' } },
      { tipo: 'estado-desejado', estado: { cacheTtlMs: -1 } },
      { tipo: 'estado-desejado', estado: { cacheTamanho: 1.5 } },
      { tipo: 'estado-desejado', estado: { compressaoNivel: 3 } },
      { tipo: 'estado-desejado', estado: { nivelLog: 'verboso' } },
      { tipo: 'estado-desejado', estado: { amostragem: 2 } },
    ];
    for (const invalido of invalidos) expect(() => estadoDesejadoDeJson(invalido)).toThrow(ErroValidacao);
  });
});

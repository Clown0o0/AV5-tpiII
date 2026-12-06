import type { FastifyBaseLogger } from 'fastify';
import { AplicadorDaPilhaDeCache } from '../configuracao-dinamica/AplicadorDaPilhaDeCache';
import { AplicadorDeObservabilidade } from '../configuracao-dinamica/AplicadorDeObservabilidade';
import { ConfiguracaoDinamica } from '../configuracao-dinamica/ConfiguracaoDinamica';
import { MetricasDaConfiguracao } from '../configuracao-dinamica/MetricasDaConfiguracao';
import { RegistroDeAlteracoes } from '../configuracao-dinamica/RegistroDeAlteracoes';
import { NIVEL_DE_COMPRESSAO_PADRAO, type ValoresDeConfiguracao } from '../configuracao-dinamica/ValoresDeConfiguracao';
import { AjustadorDeNivelDosLoggers } from '../observabilidade/AjustadorDeNivelDosLoggers';
import type { Observabilidade } from '../observabilidade/Observabilidade';
import { TAMANHO_MAXIMO_CACHE_PADRAO, TTL_CACHE_PADRAO_MS } from '../strategies/decoradores/CacheDecorator';
import type { NomeDecorador } from '../strategies/decoradores/nomesDosDecoradores';
import type { PoliticaDeDecoradores } from '../strategies/decoradores/PoliticaDeDecoradores';
import { AMOSTRAGEM_PADRAO, type NivelDeLog } from './configuracao';

export interface AjustesIniciais {
  readonly nivelLog: NivelDeLog;
  readonly amostragem: number;
}

export const AJUSTES_PADRAO: AjustesIniciais = { nivelLog: 'info', amostragem: AMOSTRAGEM_PADRAO };

export interface PilhaGovernada {
  readonly politica: PoliticaDeDecoradores;
  readonly pilhaBase: readonly NomeDecorador[];
}

export function valoresBase(ajustes: AjustesIniciais, cacheLigado: boolean): ValoresDeConfiguracao {
  return {
    estrategiaForcada: null,
    cacheLigado,
    cacheTtlMs: TTL_CACHE_PADRAO_MS,
    cacheTamanho: TAMANHO_MAXIMO_CACHE_PADRAO,
    compressaoNivel: NIVEL_DE_COMPRESSAO_PADRAO,
    nivelLog: ajustes.nivelLog,
    amostragem: ajustes.amostragem,
  };
}

export function montarConfiguracaoDinamica(
  base: ValoresDeConfiguracao,
  observabilidade: Observabilidade,
  logger: FastifyBaseLogger,
  pilha?: PilhaGovernada,
): ConfiguracaoDinamica {
  const loggers = observabilidade.logger && observabilidade.logger !== logger ? [observabilidade.logger, logger] : [logger];
  const configuracao = new ConfiguracaoDinamica(base).registrar(
    new RegistroDeAlteracoes(logger),
    new AplicadorDeObservabilidade(new AjustadorDeNivelDosLoggers(loggers), observabilidade.rastreador),
    new MetricasDaConfiguracao(observabilidade.metricas, base),
  );
  return pilha ? configuracao.registrar(new AplicadorDaPilhaDeCache(pilha.politica, pilha.pilhaBase)) : configuracao;
}

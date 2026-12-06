import type { TipoEstrategia } from '../domain/entities/Projeto';
import type { NivelDeLog } from '../composicao/configuracao';

export const NIVEL_DE_COMPRESSAO_PADRAO = 1;
export const NIVEL_DE_COMPRESSAO_MAXIMO = 2;

export interface ValoresDeConfiguracao {
  readonly estrategiaForcada: TipoEstrategia | null;
  readonly cacheLigado: boolean;
  readonly cacheTtlMs: number;
  readonly cacheTamanho: number;
  readonly compressaoNivel: number;
  readonly nivelLog: NivelDeLog;
  readonly amostragem: number;
}

export type ChaveDeConfiguracao = keyof ValoresDeConfiguracao;
export type EstadoDesejado = Partial<ValoresDeConfiguracao>;
export type ValorDeConfiguracao = ValoresDeConfiguracao[ChaveDeConfiguracao];

export const CHAVES_DE_CONFIGURACAO: readonly ChaveDeConfiguracao[] = [
  'estrategiaForcada',
  'cacheLigado',
  'cacheTtlMs',
  'cacheTamanho',
  'compressaoNivel',
  'nivelLog',
  'amostragem',
];

export interface AlteracaoDeConfiguracao {
  readonly tipo: ChaveDeConfiguracao;
  readonly antes: ValorDeConfiguracao;
  readonly depois: ValorDeConfiguracao;
}

export interface OuvinteDeConfiguracao {
  aoAlterar(alteracoes: readonly AlteracaoDeConfiguracao[], valores: ValoresDeConfiguracao): void;
}

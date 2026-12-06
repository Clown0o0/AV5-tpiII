import type { TipoEstrategia } from '../domain/entities/Projeto';
import type { ParametrosDoCache } from '../strategies/decoradores/ParametrosDoCache';
import type { FonteDeEstrategiaForcada } from '../strategies/CatalogoComEstrategiaForcada';
import {
  CHAVES_DE_CONFIGURACAO,
  type AlteracaoDeConfiguracao,
  type EstadoDesejado,
  type OuvinteDeConfiguracao,
  type ValoresDeConfiguracao,
} from './ValoresDeConfiguracao';

export class ConfiguracaoDinamica implements ParametrosDoCache, FonteDeEstrategiaForcada {
  private atual: ValoresDeConfiguracao;
  private readonly ouvintes: OuvinteDeConfiguracao[] = [];

  constructor(private readonly base: ValoresDeConfiguracao) {
    this.atual = base;
  }

  get valores(): ValoresDeConfiguracao {
    return this.atual;
  }

  registrar(...ouvintes: OuvinteDeConfiguracao[]): this {
    this.ouvintes.push(...ouvintes);
    return this;
  }

  aplicar(desejado: EstadoDesejado): readonly AlteracaoDeConfiguracao[] {
    const novo: ValoresDeConfiguracao = { ...this.base, ...desejado };
    const alteracoes = CHAVES_DE_CONFIGURACAO.filter((chave) => novo[chave] !== this.atual[chave]).map((tipo) => ({
      tipo,
      antes: this.atual[tipo],
      depois: novo[tipo],
    }));
    if (alteracoes.length === 0) return alteracoes;
    this.atual = novo;
    for (const ouvinte of this.ouvintes) ouvinte.aoAlterar(alteracoes, novo);
    return alteracoes;
  }

  estrategiaForcada(): TipoEstrategia | null {
    return this.atual.estrategiaForcada;
  }

  ttlMs(): number {
    return this.atual.cacheTtlMs;
  }

  tamanhoMaximo(): number {
    return this.atual.cacheTamanho;
  }

  nivelDeCompressao(): number {
    return this.atual.compressaoNivel;
  }
}

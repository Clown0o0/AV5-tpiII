import type { ChaveDeConfiguracao, EstadoDesejado, ValoresDeConfiguracao } from '../configuracao-dinamica/ValoresDeConfiguracao';
import { SERVICOS_GOVERNADOS, type ServicoGovernado } from '../mensageria/filas';

export class EstadoDesejadoDosServicos {
  private readonly estados = new Map<ServicoGovernado, EstadoDesejado>();

  obter(servico: ServicoGovernado): EstadoDesejado {
    return this.estados.get(servico) ?? {};
  }

  alterar(servico: ServicoGovernado, alteracao: (atual: EstadoDesejado) => EstadoDesejado): void {
    this.estados.set(servico, { ...alteracao(this.obter(servico)) });
  }

  servicos(): readonly ServicoGovernado[] {
    return SERVICOS_GOVERNADOS;
  }
}

export function semCampos(estado: EstadoDesejado, chaves: readonly ChaveDeConfiguracao[]): EstadoDesejado {
  const copia: { -readonly [K in ChaveDeConfiguracao]?: ValoresDeConfiguracao[K] } = { ...estado };
  for (const chave of chaves) delete copia[chave];
  return copia;
}

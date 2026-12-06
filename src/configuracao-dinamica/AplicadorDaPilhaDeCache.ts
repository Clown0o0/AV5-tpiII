import type { NomeDecorador } from '../strategies/decoradores/nomesDosDecoradores';
import type { PoliticaDeDecoradores } from '../strategies/decoradores/PoliticaDeDecoradores';
import type { AlteracaoDeConfiguracao, OuvinteDeConfiguracao, ValoresDeConfiguracao } from './ValoresDeConfiguracao';

export class AplicadorDaPilhaDeCache implements OuvinteDeConfiguracao {
  constructor(
    private readonly politica: PoliticaDeDecoradores,
    private readonly pilhaBase: readonly NomeDecorador[],
  ) {}

  aoAlterar(alteracoes: readonly AlteracaoDeConfiguracao[], valores: ValoresDeConfiguracao): void {
    if (!alteracoes.some((alteracao) => alteracao.tipo === 'cacheLigado')) return;
    const semCache = this.pilhaBase.filter((nome) => nome !== 'cache');
    this.politica.definirPilhaPadrao(valores.cacheLigado ? ['cache', ...semCache] : semCache);
  }
}

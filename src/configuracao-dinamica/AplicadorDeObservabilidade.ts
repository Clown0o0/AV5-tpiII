import type { AjustadorDeNivelDeLog } from '../observabilidade/AjustadorDeNivelDeLog';
import type { Rastreador } from '../observabilidade/Rastreador';
import type { AlteracaoDeConfiguracao, OuvinteDeConfiguracao, ValoresDeConfiguracao } from './ValoresDeConfiguracao';

export class AplicadorDeObservabilidade implements OuvinteDeConfiguracao {
  constructor(
    private readonly nivelDeLog: AjustadorDeNivelDeLog,
    private readonly rastreador: Rastreador,
  ) {}

  aoAlterar(alteracoes: readonly AlteracaoDeConfiguracao[], valores: ValoresDeConfiguracao): void {
    const tipos = new Set(alteracoes.map((alteracao) => alteracao.tipo));
    if (tipos.has('nivelLog')) this.nivelDeLog.definir(valores.nivelLog);
    if (tipos.has('amostragem')) this.rastreador.definirAmostragem(valores.amostragem);
  }
}

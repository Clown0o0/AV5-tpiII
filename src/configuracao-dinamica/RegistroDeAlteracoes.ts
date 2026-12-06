import type { LoggerDeServico } from '../mensageria/LoggerDeServico';
import type { AlteracaoDeConfiguracao, OuvinteDeConfiguracao } from './ValoresDeConfiguracao';

export class RegistroDeAlteracoes implements OuvinteDeConfiguracao {
  constructor(private readonly logger: LoggerDeServico) {}

  aoAlterar(alteracoes: readonly AlteracaoDeConfiguracao[]): void {
    for (const alteracao of alteracoes) {
      this.logger.warn({ auditoria: true, configuracao: alteracao.tipo, antes: alteracao.antes, depois: alteracao.depois }, 'configuração dinâmica alterada');
    }
  }
}

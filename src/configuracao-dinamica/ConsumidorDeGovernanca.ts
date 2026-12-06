import type { BarramentoDeDifusao } from '../domain/ports/BarramentoDeDifusao';
import { estadoDesejadoDeJson } from '../mensageria/codecs/estadoDesejadoJson';
import type { ConfiguracaoDinamica } from './ConfiguracaoDinamica';

export class ConsumidorDeGovernanca {
  constructor(
    private readonly barramento: BarramentoDeDifusao,
    private readonly canal: string,
    private readonly configuracao: ConfiguracaoDinamica,
  ) {}

  iniciar(): Promise<void> {
    return this.barramento.assinarDifusao(this.canal, async (conteudo) => {
      this.configuracao.aplicar(estadoDesejadoDeJson(conteudo));
    });
  }
}

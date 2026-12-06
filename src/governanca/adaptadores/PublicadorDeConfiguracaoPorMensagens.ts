import type { EstadoDesejado } from '../../configuracao-dinamica/ValoresDeConfiguracao';
import type { BarramentoDeDifusao } from '../../domain/ports/BarramentoDeDifusao';
import { estadoDesejadoParaJson } from '../../mensageria/codecs/estadoDesejadoJson';
import { CANAIS_DE_GOVERNANCA, type ServicoGovernado } from '../../mensageria/filas';
import type { PublicadorDeConfiguracao } from '../PublicadorDeConfiguracao';

export class PublicadorDeConfiguracaoPorMensagens implements PublicadorDeConfiguracao {
  constructor(
    private readonly barramento: BarramentoDeDifusao,
    private readonly relogio: () => number,
  ) {}

  publicar(servico: ServicoGovernado, estado: EstadoDesejado): Promise<void> {
    return this.barramento.publicarDifusao(CANAIS_DE_GOVERNANCA[servico], estadoDesejadoParaJson(servico, estado, new Date(this.relogio())));
  }
}

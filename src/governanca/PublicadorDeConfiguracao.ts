import type { EstadoDesejado } from '../configuracao-dinamica/ValoresDeConfiguracao';
import type { ServicoGovernado } from '../mensageria/filas';

export interface PublicadorDeConfiguracao {
  publicar(servico: ServicoGovernado, estado: EstadoDesejado): Promise<void>;
}

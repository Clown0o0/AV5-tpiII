import type { NivelDeLog } from '../../composicao/configuracao';
import type { AuditoriaDeGovernanca } from '../AuditoriaDeGovernanca';
import type { ControladorDeContainers } from '../ControladorDeContainers';
import { semCampos, type EstadoDesejadoDosServicos } from '../EstadoDesejadoDosServicos';
import type { RegraDeGovernanca } from '../RegraDeGovernanca';

export interface OpcoesRegraDeVolume {
  readonly limiteBytes: number;
  readonly volumes: readonly string[];
  readonly amostragemReduzida: number;
  readonly nivelReduzido: NivelDeLog;
  readonly fatorDeRestauracao: number;
}

const BYTES_POR_MB = 1024 * 1024;

export class RegraDeVolume implements RegraDeGovernanca {
  readonly nome = 'volume-observabilidade';
  private reduzido = false;

  constructor(
    private readonly controlador: ControladorDeContainers,
    private readonly estado: EstadoDesejadoDosServicos,
    private readonly auditoria: AuditoriaDeGovernanca,
    private readonly opcoes: OpcoesRegraDeVolume,
  ) {}

  async avaliar(): Promise<void> {
    const total = (await this.controlador.usoDosVolumes())
      .filter((volume) => this.opcoes.volumes.some((nome) => volume.nome === nome || volume.nome.endsWith(`_${nome}`)))
      .reduce((soma, volume) => soma + Math.max(0, volume.bytes), 0);
    const totalMb = total / BYTES_POR_MB;
    this.auditoria.observar(this.nome, 'volumes', totalMb);
    const limiteMb = this.opcoes.limiteBytes / BYTES_POR_MB;
    if (!this.reduzido && total > this.opcoes.limiteBytes) {
      for (const servico of this.estado.servicos()) {
        this.estado.alterar(servico, (atual) => ({ ...atual, amostragem: this.opcoes.amostragemReduzida, nivelLog: this.opcoes.nivelReduzido }));
      }
      this.reduzido = true;
      this.registrar(totalMb, limiteMb, 'reduzir-telemetria', 'amostragem=padrão;nivelLog=padrão', `amostragem=${this.opcoes.amostragemReduzida};nivelLog=${this.opcoes.nivelReduzido}`);
    } else if (this.reduzido && total < this.opcoes.limiteBytes * this.opcoes.fatorDeRestauracao) {
      for (const servico of this.estado.servicos()) this.estado.alterar(servico, (atual) => semCampos(atual, ['amostragem', 'nivelLog']));
      this.reduzido = false;
      this.registrar(totalMb, limiteMb * this.opcoes.fatorDeRestauracao, 'restaurar-telemetria', `amostragem=${this.opcoes.amostragemReduzida};nivelLog=${this.opcoes.nivelReduzido}`, 'amostragem=padrão;nivelLog=padrão');
    }
  }

  private registrar(observado: number, limite: number, decisao: string, antes: string, depois: string): void {
    this.auditoria.registrar({ regra: this.nome, metrica: 'volumes de observabilidade (MB)', observado, limite, decisao, alvo: 'todos os serviços', antes, depois });
  }
}

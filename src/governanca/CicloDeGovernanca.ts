import type { LoggerDeServico } from '../mensageria/LoggerDeServico';
import type { Contador } from '../observabilidade/Metricas';
import type { EstadoDesejadoDosServicos } from './EstadoDesejadoDosServicos';
import type { PublicadorDeConfiguracao } from './PublicadorDeConfiguracao';
import type { RegraDeGovernanca } from './RegraDeGovernanca';

export interface DependenciasDoCicloDeGovernanca {
  readonly regras: readonly RegraDeGovernanca[];
  readonly estado: EstadoDesejadoDosServicos;
  readonly publicador: PublicadorDeConfiguracao;
  readonly logger: LoggerDeServico;
  readonly intervaloMs: number;
  readonly relogio: () => number;
  readonly ciclos: Contador;
}

export class CicloDeGovernanca {
  private temporizador: NodeJS.Timeout | undefined;
  private emExecucao: Promise<void> | undefined;

  constructor(private readonly deps: DependenciasDoCicloDeGovernanca) {}

  iniciar(): void {
    this.temporizador = setInterval(() => void this.executar(), this.deps.intervaloMs);
    this.temporizador.unref();
    void this.executar();
  }

  async parar(): Promise<void> {
    clearInterval(this.temporizador);
    this.temporizador = undefined;
    await this.emExecucao;
  }

  executar(): Promise<void> {
    this.emExecucao ??= this.rodar().finally(() => {
      this.emExecucao = undefined;
    });
    return this.emExecucao;
  }

  private async rodar(): Promise<void> {
    const agora = this.deps.relogio();
    for (const regra of this.deps.regras) {
      try {
        await regra.avaliar(agora);
      } catch (erro) {
        this.deps.logger.warn({ err: erro, regra: regra.nome }, 'regra de governança não pôde ser avaliada');
      }
    }
    for (const servico of this.deps.estado.servicos()) {
      try {
        await this.deps.publicador.publicar(servico, this.deps.estado.obter(servico));
      } catch (erro) {
        this.deps.logger.warn({ err: erro, servico }, 'estado desejado não publicado');
      }
    }
    this.deps.ciclos.incrementar();
  }
}

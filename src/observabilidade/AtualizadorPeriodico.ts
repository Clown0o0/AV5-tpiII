import type { LoggerDeServico } from '../mensageria/LoggerDeServico';

export class AtualizadorPeriodico {
  private temporizador: NodeJS.Timeout | undefined;

  constructor(
    private readonly nome: string,
    private readonly atualizar: () => Promise<void>,
    private readonly intervaloMs: number,
    private readonly logger: LoggerDeServico,
  ) {}

  async iniciar(): Promise<void> {
    await this.executar();
    this.temporizador = setInterval(() => void this.executar(), this.intervaloMs);
    this.temporizador.unref();
  }

  parar(): void {
    clearInterval(this.temporizador);
    this.temporizador = undefined;
  }

  private async executar(): Promise<void> {
    try {
      await this.atualizar();
    } catch (erro) {
      this.logger.warn({ err: erro, atualizador: this.nome }, 'falha ao atualizar métricas');
    }
  }
}

import type { AjustadorDeNivelDeLog } from './AjustadorDeNivelDeLog';

export interface LoggerComNivel {
  level: string;
}

export class AjustadorDeNivelDosLoggers implements AjustadorDeNivelDeLog {
  constructor(private readonly loggers: readonly LoggerComNivel[]) {}

  definir(nivel: string): void {
    for (const logger of this.loggers) logger.level = nivel;
  }
}

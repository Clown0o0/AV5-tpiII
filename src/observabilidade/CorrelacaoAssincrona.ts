import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { Correlacao } from './Correlacao';

export class CorrelacaoAssincrona implements Correlacao {
  private readonly armazenamento = new AsyncLocalStorage<string>();

  atual(): string | undefined {
    return this.armazenamento.getStore();
  }

  executar<T>(id: string, acao: () => T): T {
    return this.armazenamento.run(id, acao);
  }

  gerar(): string {
    return randomUUID();
  }
}

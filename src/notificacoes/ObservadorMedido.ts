import type { EventoIntegrado } from '../mensageria/codecs/eventoIntegradoJson';
import type { Contador } from '../observabilidade/Metricas';
import type { ObservadorDeEventoIntegrado } from './ObservadorDeEventoIntegrado';

export class ObservadorMedido implements ObservadorDeEventoIntegrado {
  constructor(
    private readonly interno: ObservadorDeEventoIntegrado,
    private readonly canal: string,
    private readonly entregas: Contador,
  ) {}

  get nome(): string {
    return this.interno.nome;
  }

  async atualizar(evento: EventoIntegrado): Promise<void> {
    try {
      await this.interno.atualizar(evento);
      this.entregas.incrementar({ canal: this.canal, resultado: 'ok' });
    } catch (erro) {
      this.entregas.incrementar({ canal: this.canal, resultado: 'falha' });
      throw erro;
    }
  }
}

import { performance } from 'node:perf_hooks';
import type { Profissional } from '../../domain/entities/Profissional';
import type { Histograma } from '../../observabilidade/Metricas';
import type { CandidatoPontuado, ContextoEstrategia, RecomendacaoStrategy } from '../RecomendacaoStrategy';
import { DecoradorDeRecomendacao } from './DecoradorDeRecomendacao';

const MILISSEGUNDOS_POR_SEGUNDO = 1000;

export class MetricasDecorator extends DecoradorDeRecomendacao {
  constructor(
    interno: RecomendacaoStrategy,
    private readonly duracao: Histograma,
    private readonly medirTempo: () => number = () => performance.now(),
  ) {
    super(interno);
  }

  recomendar(candidatos: readonly Profissional[], contexto: ContextoEstrategia): CandidatoPontuado[] {
    const inicio = this.medirTempo();
    try {
      return this.interno.recomendar(candidatos, contexto);
    } finally {
      this.duracao.observar((this.medirTempo() - inicio) / MILISSEGUNDOS_POR_SEGUNDO, { estrategia: this.tipo });
    }
  }
}

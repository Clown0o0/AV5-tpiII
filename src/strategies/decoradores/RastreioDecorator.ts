import type { Profissional } from '../../domain/entities/Profissional';
import { rastrearSincrono } from '../../observabilidade/rastrear';
import type { Rastreador } from '../../observabilidade/Rastreador';
import type { CandidatoPontuado, ContextoEstrategia, RecomendacaoStrategy } from '../RecomendacaoStrategy';
import { DecoradorDeRecomendacao } from './DecoradorDeRecomendacao';

export class RastreioDecorator extends DecoradorDeRecomendacao {
  constructor(
    interno: RecomendacaoStrategy,
    private readonly rastreador: Rastreador,
  ) {
    super(interno);
  }

  recomendar(candidatos: readonly Profissional[], contexto: ContextoEstrategia): CandidatoPontuado[] {
    return rastrearSincrono(
      this.rastreador,
      `estrategia ${this.tipo}`,
      { tipo: 'interno', atributos: { 'cinebridge.estrategia': this.tipo, 'cinebridge.papel': contexto.papel, 'cinebridge.candidatos': candidatos.length } },
      () => this.interno.recomendar(candidatos, contexto),
    );
  }
}

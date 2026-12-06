import type { Profissional } from '../../domain/entities/Profissional';
import { arredondar, type CandidatoPontuado, type ContextoEstrategia, type RecomendacaoStrategy } from '../RecomendacaoStrategy';
import { DecoradorDeRecomendacao } from './DecoradorDeRecomendacao';

const DETALHES_COMPRIMIDOS: Readonly<Record<string, number>> = Object.freeze({});
const NIVEL_SEM_COMPRESSAO = 0;
const NIVEL_PADRAO = 1;
const NIVEL_MAXIMO = 2;
const CASAS_NO_NIVEL_MAXIMO = 2;

export class CompressaoDecorator extends DecoradorDeRecomendacao {
  constructor(
    interno: RecomendacaoStrategy,
    private readonly nivel: () => number = () => NIVEL_PADRAO,
  ) {
    super(interno);
  }

  recomendar(candidatos: readonly Profissional[], contexto: ContextoEstrategia): CandidatoPontuado[] {
    const nivel = this.nivel();
    const ranking = this.interno.recomendar(candidatos, contexto);
    if (nivel <= NIVEL_SEM_COMPRESSAO) return ranking;
    return ranking.map((candidato) => ({
      profissional: candidato.profissional,
      score: nivel >= NIVEL_MAXIMO ? arredondar(candidato.score, CASAS_NO_NIVEL_MAXIMO) : candidato.score,
      detalhes: DETALHES_COMPRIMIDOS,
    }));
  }
}

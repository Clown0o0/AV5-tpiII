import type { TipoEstrategia } from '../domain/entities/Projeto';
import type { CatalogoEstrategias, RecomendacaoStrategy } from './RecomendacaoStrategy';

export interface FonteDeEstrategiaForcada {
  estrategiaForcada(): TipoEstrategia | null;
}

export class CatalogoComEstrategiaForcada implements CatalogoEstrategias {
  constructor(
    private readonly interno: CatalogoEstrategias,
    private readonly fonte: FonteDeEstrategiaForcada,
  ) {}

  obter(tipo: TipoEstrategia): RecomendacaoStrategy {
    return this.interno.obter(this.fonte.estrategiaForcada() ?? tipo);
  }

  tipos(): TipoEstrategia[] {
    return this.interno.tipos();
  }
}

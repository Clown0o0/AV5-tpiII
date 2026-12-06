import type { ContagemDeProjetos } from '../domain/ports/ContagemDeProjetos';
import type { Medidor, Metricas } from '../observabilidade/Metricas';

export class MetricasDeProjetos {
  private readonly ativos: Medidor;

  constructor(
    private readonly contagem: ContagemDeProjetos,
    metricas: Metricas,
  ) {
    this.ativos = metricas.medidor({ nome: 'cinebridge_projetos_ativos', ajuda: 'Projetos ativos (equipe não finalizada) por gênero', rotulos: ['genero'] });
  }

  async atualizar(): Promise<void> {
    const porGenero = await this.contagem.contarAtivosPorGenero();
    this.ativos.zerar();
    for (const [genero, quantidade] of porGenero) this.ativos.definir(quantidade, { genero });
  }
}

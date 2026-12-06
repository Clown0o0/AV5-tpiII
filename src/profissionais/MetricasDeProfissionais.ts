import type { ContagemDeProfissionais } from '../domain/ports/ContagemDeProfissionais';
import type { Medidor, Metricas } from '../observabilidade/Metricas';

export class MetricasDeProfissionais {
  private readonly cadastrados: Medidor;
  private readonly porEspecialidade: Medidor;

  constructor(
    private readonly contagem: ContagemDeProfissionais,
    metricas: Metricas,
  ) {
    this.cadastrados = metricas.medidor({ nome: 'cinebridge_profissionais_cadastrados', ajuda: 'Total de profissionais cadastrados' });
    this.porEspecialidade = metricas.medidor({
      nome: 'cinebridge_profissionais_por_especialidade',
      ajuda: 'Profissionais cadastrados por especialidade',
      rotulos: ['especialidade'],
    });
  }

  async atualizar(): Promise<void> {
    const { total, porEspecialidade } = await this.contagem.contar();
    this.cadastrados.definir(total);
    this.porEspecialidade.zerar();
    for (const [especialidade, quantidade] of porEspecialidade) this.porEspecialidade.definir(quantidade, { especialidade });
  }
}

import type { Contador, Histograma } from '../../observabilidade/Metricas';
import type { CriadorDeVisitorDeCompatibilidade } from '../../services/GeradorDeRelatorio';
import { EstruturaEquipe } from '../../visitors/ProjetoVisitor';
import { EVENTOS, type EquipeFinalizada, type EventoRecomendacao, type RecomendacaoGerada } from '../EventTypes';
import type { Observador } from '../RecomendacaoEventEmitter';

export interface InstrumentosDeNegocio {
  readonly recomendacoes: Contador;
  readonly convites: Contador;
  readonly formacaoDeEquipe: Histograma;
  readonly compatibilidade: Histograma;
  readonly receitaPotencial: Contador;
}

const MILISSEGUNDOS_POR_SEGUNDO = 1000;

export class MetricasDeNegocioObservador implements Observador {
  readonly nome = 'metricas-de-negocio';

  constructor(
    private readonly instrumentos: InstrumentosDeNegocio,
    private readonly comissao: number,
    private readonly criarCompatibilidade: CriadorDeVisitorDeCompatibilidade,
  ) {}

  atualizar(evento: EventoRecomendacao): void {
    if (evento.nome === EVENTOS.RECOMENDACAO_GERADA) this.registrarRecomendacao(evento.payload);
    else if (evento.nome === EVENTOS.CONVITE_ACEITO) this.instrumentos.convites.incrementar({ resposta: 'aceito' });
    else if (evento.nome === EVENTOS.CONVITE_RECUSADO) this.instrumentos.convites.incrementar({ resposta: 'recusado' });
    else if (evento.nome === EVENTOS.EQUIPE_FINALIZADA) this.registrarFinalizacao(evento.payload);
  }

  private registrarRecomendacao(gerada: RecomendacaoGerada): void {
    const estrategia = gerada.recomendacao.estrategia;
    this.instrumentos.recomendacoes.incrementar({ estrategia, motivo: gerada.motivo });
    const compatibilidade = new EstruturaEquipe(gerada.projeto, gerada.recomendacao, gerada.profissionaisSugeridos).aceitar(this.criarCompatibilidade());
    this.instrumentos.compatibilidade.observar(compatibilidade.indiceGeral, { estrategia });
  }

  private registrarFinalizacao(finalizada: EquipeFinalizada): void {
    const segundos = (finalizada.ocorridoEm.getTime() - finalizada.projeto.criadoEm.getTime()) / MILISSEGUNDOS_POR_SEGUNDO;
    this.instrumentos.formacaoDeEquipe.observar(Math.max(0, segundos));
    this.instrumentos.receitaPotencial.incrementar({}, finalizada.projeto.orcamentoTotal * this.comissao);
  }
}

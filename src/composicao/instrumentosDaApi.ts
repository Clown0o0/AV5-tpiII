import type { InstrumentosDeNegocio } from '../events/observadores/MetricasDeNegocioObservador';
import type { Contador, Histograma, Metricas } from '../observabilidade/Metricas';

export interface InstrumentosDaApi {
  readonly duracaoDaEstrategia: Histograma;
  readonly consultasAoCache: Contador;
  readonly negocio: InstrumentosDeNegocio;
}

export function criarInstrumentosDaApi(metricas: Metricas): InstrumentosDaApi {
  return {
    duracaoDaEstrategia: metricas.histograma({
      nome: 'cinebridge_recomendacao_estrategia_duracao_segundos',
      ajuda: 'Tempo de execução de cada algoritmo de recomendação',
      rotulos: ['estrategia'],
      faixas: [0.0005, 0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
    }),
    consultasAoCache: metricas.contador({ nome: 'cinebridge_cache_recomendacao_consultas_total', ajuda: 'Consultas ao cache de recomendações', rotulos: ['resultado'] }),
    negocio: {
      recomendacoes: metricas.contador({ nome: 'cinebridge_recomendacoes_geradas_total', ajuda: 'Recomendações de equipe geradas', rotulos: ['estrategia', 'motivo'] }),
      convites: metricas.contador({ nome: 'cinebridge_convites_respondidos_total', ajuda: 'Convites respondidos pelos profissionais', rotulos: ['resposta'] }),
      formacaoDeEquipe: metricas.histograma({
        nome: 'cinebridge_formacao_equipe_segundos',
        ajuda: 'Tempo entre a criação do projeto e a equipe finalizada',
        faixas: [1, 10, 60, 300, 900, 3600, 14400, 86400, 604800],
      }),
      compatibilidade: metricas.histograma({
        nome: 'cinebridge_equipe_compatibilidade',
        ajuda: 'Índice de compatibilidade da equipe recomendada (CompatibilidadeEquipeVisitor) por estratégia',
        rotulos: ['estrategia'],
        faixas: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
      }),
      receitaPotencial: metricas.contador({ nome: 'cinebridge_receita_potencial_reais_total', ajuda: 'Soma dos orçamentos dos projetos finalizados vezes a comissão da plataforma' }),
    },
  };
}

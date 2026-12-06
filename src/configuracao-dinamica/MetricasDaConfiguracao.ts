import { NIVEIS_DE_LOG } from '../composicao/configuracao';
import { TIPOS_ESTRATEGIA } from '../domain/entities/Projeto';
import type { Contador, Medidor, Metricas } from '../observabilidade/Metricas';
import type { AlteracaoDeConfiguracao, OuvinteDeConfiguracao, ValoresDeConfiguracao } from './ValoresDeConfiguracao';

const SEM_ESTRATEGIA_FORCADA = 'NENHUMA';
const MILISSEGUNDOS_POR_SEGUNDO = 1000;

export class MetricasDaConfiguracao implements OuvinteDeConfiguracao {
  private readonly estrategia: Medidor;
  private readonly cacheLigado: Medidor;
  private readonly cacheTtl: Medidor;
  private readonly cacheTamanho: Medidor;
  private readonly compressao: Medidor;
  private readonly amostragem: Medidor;
  private readonly nivelLog: Medidor;
  private readonly alteracoes: Contador;

  constructor(metricas: Metricas, iniciais: ValoresDeConfiguracao) {
    this.estrategia = metricas.medidor({ nome: 'cinebridge_config_estrategia_forcada', ajuda: 'Estratégia forçada pela governança (1 = ativa)', rotulos: ['estrategia'] });
    this.cacheLigado = metricas.medidor({ nome: 'cinebridge_config_cache_ligado', ajuda: 'Cache de recomendações ligado (1) ou desligado (0)' });
    this.cacheTtl = metricas.medidor({ nome: 'cinebridge_config_cache_ttl_segundos', ajuda: 'TTL do cache de recomendações' });
    this.cacheTamanho = metricas.medidor({ nome: 'cinebridge_config_cache_tamanho', ajuda: 'Tamanho máximo do cache de recomendações' });
    this.compressao = metricas.medidor({ nome: 'cinebridge_config_compressao_nivel', ajuda: 'Nível de compressão das recomendações' });
    this.amostragem = metricas.medidor({ nome: 'cinebridge_config_amostragem_tracos', ajuda: 'Taxa de amostragem de traços' });
    this.nivelLog = metricas.medidor({ nome: 'cinebridge_config_nivel_log', ajuda: 'Nível mínimo de log ativo (1 = ativo)', rotulos: ['nivel'] });
    this.alteracoes = metricas.contador({ nome: 'cinebridge_config_alteracoes_total', ajuda: 'Alterações da configuração dinâmica por tipo', rotulos: ['tipo'] });
    this.publicar(iniciais);
  }

  aoAlterar(alteracoes: readonly AlteracaoDeConfiguracao[], valores: ValoresDeConfiguracao): void {
    for (const alteracao of alteracoes) this.alteracoes.incrementar({ tipo: alteracao.tipo });
    this.publicar(valores);
  }

  private publicar(valores: ValoresDeConfiguracao): void {
    const forcada = valores.estrategiaForcada ?? SEM_ESTRATEGIA_FORCADA;
    for (const estrategia of [SEM_ESTRATEGIA_FORCADA, ...TIPOS_ESTRATEGIA]) this.estrategia.definir(estrategia === forcada ? 1 : 0, { estrategia });
    this.cacheLigado.definir(valores.cacheLigado ? 1 : 0);
    this.cacheTtl.definir(valores.cacheTtlMs / MILISSEGUNDOS_POR_SEGUNDO);
    this.cacheTamanho.definir(valores.cacheTamanho);
    this.compressao.definir(valores.compressaoNivel);
    this.amostragem.definir(valores.amostragem);
    for (const nivel of NIVEIS_DE_LOG) this.nivelLog.definir(nivel === valores.nivelLog ? 1 : 0, { nivel });
  }
}

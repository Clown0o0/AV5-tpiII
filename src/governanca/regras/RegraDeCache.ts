import { primeiroValor } from '../amostras';
import type { AuditoriaDeGovernanca } from '../AuditoriaDeGovernanca';
import type { EstadoDesejadoDosServicos } from '../EstadoDesejadoDosServicos';
import type { FonteDeMetricas } from '../FonteDeMetricas';
import type { RegraDeGovernanca } from '../RegraDeGovernanca';

export interface OpcoesRegraDeCache {
  readonly acertoMinimo: number;
  readonly acertoMaximo: number;
  readonly ttlBaseMs: number;
  readonly ttlPassoMs: number;
  readonly ttlMinimoMs: number;
  readonly ttlMaximoMs: number;
  readonly tamanhoBase: number;
  readonly tamanhoPasso: number;
  readonly tamanhoMaximo: number;
  readonly cooldownMs: number;
}

export const CONSULTA_DE_ACERTO_DO_CACHE =
  'sum(rate(cinebridge_cache_recomendacao_consultas_total{servico="api",resultado="acerto"}[2m])) / sum(rate(cinebridge_cache_recomendacao_consultas_total{servico="api"}[2m]))';

export class RegraDeCache implements RegraDeGovernanca {
  readonly nome = 'acerto-cache';
  private ultimaAcao: number | undefined;

  constructor(
    private readonly fonte: FonteDeMetricas,
    private readonly estado: EstadoDesejadoDosServicos,
    private readonly auditoria: AuditoriaDeGovernanca,
    private readonly opcoes: OpcoesRegraDeCache,
  ) {}

  async avaliar(agoraMs: number): Promise<void> {
    const taxa = primeiroValor(await this.fonte.consultar(CONSULTA_DE_ACERTO_DO_CACHE));
    if (Number.isNaN(taxa)) return;
    this.auditoria.observar(this.nome, 'api', taxa);
    if (this.ultimaAcao !== undefined && agoraMs - this.ultimaAcao < this.opcoes.cooldownMs) return;
    const atual = this.estado.obter('api');
    const ttl = atual.cacheTtlMs ?? this.opcoes.ttlBaseMs;
    const tamanho = atual.cacheTamanho ?? this.opcoes.tamanhoBase;
    if (taxa < this.opcoes.acertoMinimo) {
      const novoTtl = Math.min(ttl + this.opcoes.ttlPassoMs, this.opcoes.ttlMaximoMs);
      const novoTamanho = Math.min(tamanho + this.opcoes.tamanhoPasso, this.opcoes.tamanhoMaximo);
      this.aplicar(agoraMs, taxa, this.opcoes.acertoMinimo, 'aumentar-cache', { ttl, tamanho }, { ttl: novoTtl, tamanho: novoTamanho });
    } else if (taxa > this.opcoes.acertoMaximo) {
      const novoTtl = Math.max(ttl - this.opcoes.ttlPassoMs, this.opcoes.ttlMinimoMs);
      this.aplicar(agoraMs, taxa, this.opcoes.acertoMaximo, 'reduzir-ttl', { ttl, tamanho }, { ttl: novoTtl, tamanho });
    }
  }

  private aplicar(
    agoraMs: number,
    taxa: number,
    limite: number,
    decisao: string,
    antes: { ttl: number; tamanho: number },
    depois: { ttl: number; tamanho: number },
  ): void {
    if (antes.ttl === depois.ttl && antes.tamanho === depois.tamanho) return;
    this.estado.alterar('api', (atual) => ({ ...atual, cacheTtlMs: depois.ttl, cacheTamanho: depois.tamanho }));
    this.ultimaAcao = agoraMs;
    this.auditoria.registrar({
      regra: this.nome,
      metrica: 'taxa de acerto do cache',
      observado: taxa,
      limite,
      decisao,
      alvo: 'api',
      antes: `ttlMs=${antes.ttl};tamanho=${antes.tamanho}`,
      depois: `ttlMs=${depois.ttl};tamanho=${depois.tamanho}`,
    });
  }
}

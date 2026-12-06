import type { TipoEstrategia } from '../../domain/entities/Projeto';
import { primeiroValor } from '../amostras';
import type { AuditoriaDeGovernanca } from '../AuditoriaDeGovernanca';
import { semCampos, type EstadoDesejadoDosServicos } from '../EstadoDesejadoDosServicos';
import type { FonteDeMetricas } from '../FonteDeMetricas';
import { JanelaSustentada } from '../JanelaSustentada';
import type { RegraDeGovernanca } from '../RegraDeGovernanca';

export interface OpcoesRegraDeLatencia {
  readonly limiteS: number;
  readonly janelaMs: number;
  readonly estrategia: TipoEstrategia;
  readonly fatorDeRetorno: number;
}

export const CONSULTA_DE_LATENCIA =
  'histogram_quantile(0.95, sum by (le) (rate(cinebridge_http_requisicao_duracao_segundos_bucket{servico="api",rota="/projetos/recomendar"}[1m])))';

export class RegraDeLatencia implements RegraDeGovernanca {
  readonly nome = 'latencia-recomendador';
  private readonly acima: JanelaSustentada;
  private readonly abaixo: JanelaSustentada;

  constructor(
    private readonly fonte: FonteDeMetricas,
    private readonly estado: EstadoDesejadoDosServicos,
    private readonly auditoria: AuditoriaDeGovernanca,
    private readonly opcoes: OpcoesRegraDeLatencia,
  ) {
    this.acima = new JanelaSustentada(opcoes.janelaMs);
    this.abaixo = new JanelaSustentada(opcoes.janelaMs);
  }

  async avaliar(agoraMs: number): Promise<void> {
    const medida = primeiroValor(await this.fonte.consultar(CONSULTA_DE_LATENCIA));
    const latencia = Number.isNaN(medida) ? 0 : medida;
    this.auditoria.observar(this.nome, 'api', latencia);
    const forcada = this.estado.obter('api').estrategiaForcada ?? null;
    if (forcada === null) {
      this.abaixo.reiniciar();
      if (this.acima.observar(latencia > this.opcoes.limiteS, agoraMs)) this.forcar(latencia);
      return;
    }
    this.acima.reiniciar();
    const limiteDeRetorno = this.opcoes.limiteS * this.opcoes.fatorDeRetorno;
    if (this.abaixo.observar(latencia < limiteDeRetorno, agoraMs)) this.restaurar(latencia, limiteDeRetorno, forcada);
  }

  private forcar(latencia: number): void {
    this.estado.alterar('api', (atual) => ({ ...atual, estrategiaForcada: this.opcoes.estrategia }));
    this.acima.reiniciar();
    this.auditoria.registrar({
      regra: this.nome,
      metrica: 'p95 POST /projetos/recomendar (s)',
      observado: latencia,
      limite: this.opcoes.limiteS,
      decisao: 'forcar-estrategia',
      alvo: 'api',
      antes: null,
      depois: this.opcoes.estrategia,
    });
  }

  private restaurar(latencia: number, limite: number, forcada: TipoEstrategia): void {
    this.estado.alterar('api', (atual) => semCampos(atual, ['estrategiaForcada']));
    this.abaixo.reiniciar();
    this.auditoria.registrar({
      regra: this.nome,
      metrica: 'p95 POST /projetos/recomendar (s)',
      observado: latencia,
      limite,
      decisao: 'restaurar-estrategia',
      alvo: 'api',
      antes: forcada,
      depois: null,
    });
  }
}

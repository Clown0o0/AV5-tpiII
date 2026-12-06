import type { LoggerDeServico } from '../mensageria/LoggerDeServico';
import type { Contador, Medidor, Metricas } from '../observabilidade/Metricas';

export type ValorAuditado = string | number | boolean | null;

export interface RegistroDeAcao {
  readonly regra: string;
  readonly metrica: string;
  readonly observado: number;
  readonly limite: number;
  readonly decisao: string;
  readonly alvo: string;
  readonly antes: ValorAuditado;
  readonly depois: ValorAuditado;
}

export class AuditoriaDeGovernanca {
  private readonly acoes: Contador;
  private readonly observados: Medidor;

  constructor(
    private readonly logger: LoggerDeServico,
    metricas: Metricas,
  ) {
    this.acoes = metricas.contador({ nome: 'cinebridge_governanca_acoes_total', ajuda: 'Ações autônomas executadas pela governança', rotulos: ['regra', 'decisao'] });
    this.observados = metricas.medidor({ nome: 'cinebridge_governanca_valor_observado', ajuda: 'Último valor observado por regra e alvo', rotulos: ['regra', 'alvo'] });
  }

  observar(regra: string, alvo: string, valor: number): void {
    this.observados.definir(valor, { regra, alvo });
  }

  registrar(acao: RegistroDeAcao): void {
    this.acoes.incrementar({ regra: acao.regra, decisao: acao.decisao });
    this.logger.warn({ auditoria: true, ...acao }, `governança: ${acao.decisao}`);
  }
}

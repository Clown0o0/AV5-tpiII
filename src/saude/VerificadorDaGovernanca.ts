import { avaliarComLimite, LIMITE_DA_VERIFICACAO_MS, type EstadoDeSaude, type FonteDeSaude, type SituacaoDoRecurso, type Verificacao } from './VerificadorDeSaude';

export interface RelatorioDaGovernanca extends EstadoDeSaude {
  readonly mensageria: SituacaoDoRecurso;
  readonly prometheus: SituacaoDoRecurso;
}

export interface VerificacoesDaGovernanca {
  readonly mensageria: Verificacao;
  readonly prometheus: Verificacao;
}

export class VerificadorDaGovernanca implements FonteDeSaude {
  constructor(
    private readonly verificacoes: VerificacoesDaGovernanca,
    private readonly limiteMs = LIMITE_DA_VERIFICACAO_MS,
  ) {}

  async estado(): Promise<RelatorioDaGovernanca> {
    const [mensageria, prometheus] = await Promise.all([
      avaliarComLimite(this.verificacoes.mensageria, this.limiteMs),
      avaliarComLimite(this.verificacoes.prometheus, this.limiteMs),
    ]);
    return { status: mensageria === 'ok' && prometheus === 'ok' ? 'ok' : 'indisponivel', mensageria, prometheus };
  }
}

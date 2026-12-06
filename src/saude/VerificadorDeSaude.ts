export type Verificacao = () => Promise<boolean>;
export type SituacaoDoRecurso = 'ok' | 'falha';

export interface EstadoDeSaude {
  readonly status: 'ok' | 'indisponivel';
}

export interface RelatorioDeSaude extends EstadoDeSaude {
  readonly banco: SituacaoDoRecurso;
  readonly mensageria: SituacaoDoRecurso;
}

export interface FonteDeSaude {
  estado(): Promise<EstadoDeSaude>;
}

export interface VerificacoesDeSaude {
  readonly banco: Verificacao;
  readonly mensageria: Verificacao;
}

export const LIMITE_DA_VERIFICACAO_MS = 2000;

export class VerificadorDeSaude implements FonteDeSaude {
  constructor(
    private readonly verificacoes: VerificacoesDeSaude,
    private readonly limiteMs = LIMITE_DA_VERIFICACAO_MS,
  ) {}

  async estado(): Promise<RelatorioDeSaude> {
    const [banco, mensageria] = await Promise.all([
      avaliarComLimite(this.verificacoes.banco, this.limiteMs),
      avaliarComLimite(this.verificacoes.mensageria, this.limiteMs),
    ]);
    return { status: banco === 'ok' && mensageria === 'ok' ? 'ok' : 'indisponivel', banco, mensageria };
  }

}

export async function avaliarComLimite(verificacao: Verificacao, limiteMs: number): Promise<SituacaoDoRecurso> {
  let temporizador: NodeJS.Timeout | undefined;
  const limite = new Promise<boolean>((resolve) => {
    temporizador = setTimeout(() => resolve(false), limiteMs);
  });
  try {
    return (await Promise.race([verificacao(), limite])) ? 'ok' : 'falha';
  } catch {
    return 'falha';
  } finally {
    clearTimeout(temporizador);
  }
}

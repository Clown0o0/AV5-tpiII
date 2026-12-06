export const CABECALHO_DE_CORRELACAO = 'x-correlation-id';

const FORMATO_DA_CORRELACAO = /^[A-Za-z0-9._:-]{1,128}$/;

export interface Correlacao {
  atual(): string | undefined;
  executar<T>(id: string, acao: () => T): T;
  gerar(): string;
}

export function correlacaoValida(valor: unknown): string | undefined {
  return typeof valor === 'string' && FORMATO_DA_CORRELACAO.test(valor) ? valor : undefined;
}

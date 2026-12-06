import type { OpcoesDeSpan, Rastreador } from './Rastreador';

export async function rastrear<T>(rastreador: Rastreador, nome: string, opcoes: OpcoesDeSpan, acao: () => Promise<T>): Promise<T> {
  const span = rastreador.iniciar(nome, opcoes);
  try {
    return await span.dentro(acao);
  } catch (erro) {
    span.falhar(erro);
    throw erro;
  } finally {
    span.finalizar();
  }
}

export function rastrearSincrono<T>(rastreador: Rastreador, nome: string, opcoes: OpcoesDeSpan, acao: () => T): T {
  const span = rastreador.iniciar(nome, opcoes);
  try {
    return span.dentro(acao);
  } catch (erro) {
    span.falhar(erro);
    throw erro;
  } finally {
    span.finalizar();
  }
}

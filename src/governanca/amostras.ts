import type { AmostraDeMetrica } from './FonteDeMetricas';

export function primeiroValor(amostras: readonly AmostraDeMetrica[]): number {
  return amostras.find((amostra) => Number.isFinite(amostra.valor))?.valor ?? Number.NaN;
}

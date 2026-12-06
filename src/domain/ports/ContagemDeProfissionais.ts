export interface ContagemPorEspecialidade {
  readonly total: number;
  readonly porEspecialidade: ReadonlyMap<string, number>;
}

export interface ContagemDeProfissionais {
  contar(): Promise<ContagemPorEspecialidade>;
}

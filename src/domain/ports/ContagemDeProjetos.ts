export interface ContagemDeProjetos {
  contarAtivosPorGenero(): Promise<ReadonlyMap<string, number>>;
}

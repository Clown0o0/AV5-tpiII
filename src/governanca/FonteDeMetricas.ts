export interface AmostraDeMetrica {
  readonly rotulos: Readonly<Record<string, string>>;
  readonly valor: number;
}

export interface FonteDeMetricas {
  consultar(consulta: string): Promise<readonly AmostraDeMetrica[]>;
  verificar(): Promise<boolean>;
}

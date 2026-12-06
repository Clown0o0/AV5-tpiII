export type RotulosDeMetrica = Readonly<Record<string, string>>;

export interface DefinicaoDeMetrica {
  readonly nome: string;
  readonly ajuda: string;
  readonly rotulos?: readonly string[];
}

export interface DefinicaoDeHistograma extends DefinicaoDeMetrica {
  readonly faixas?: readonly number[];
}

export interface Contador {
  incrementar(rotulos?: RotulosDeMetrica, valor?: number): void;
}

export interface Histograma {
  observar(valor: number, rotulos?: RotulosDeMetrica): void;
}

export interface Medidor {
  definir(valor: number, rotulos?: RotulosDeMetrica): void;
  zerar(): void;
}

export interface Metricas {
  readonly tipoDeConteudo: string;
  contador(definicao: DefinicaoDeMetrica): Contador;
  histograma(definicao: DefinicaoDeHistograma): Histograma;
  medidor(definicao: DefinicaoDeMetrica): Medidor;
  exportar(): Promise<string>;
}

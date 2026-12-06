export type CabecalhosDePropagacao = Readonly<Record<string, string>>;
export type TipoDeSpan = 'servidor' | 'cliente' | 'produtor' | 'consumidor' | 'interno';
export type AtributosDeSpan = Readonly<Record<string, string | number | boolean>>;

export interface OpcoesDeSpan {
  readonly tipo: TipoDeSpan;
  readonly atributos?: AtributosDeSpan;
  readonly origem?: CabecalhosDePropagacao;
}

export interface IdentificacaoDoRastreio {
  readonly traceId: string;
  readonly spanId: string;
}

export interface SpanEmAndamento {
  readonly identificacao: IdentificacaoDoRastreio;
  dentro<T>(acao: () => T): T;
  atribuir(atributos: AtributosDeSpan): void;
  falhar(erro: unknown): void;
  finalizar(): void;
}

export interface Rastreador {
  iniciar(nome: string, opcoes: OpcoesDeSpan): SpanEmAndamento;
  propagar(): CabecalhosDePropagacao;
  atual(): IdentificacaoDoRastreio | undefined;
  definirAmostragem(taxa: number): void;
  encerrar(): Promise<void>;
}

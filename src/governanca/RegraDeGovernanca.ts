export interface RegraDeGovernanca {
  readonly nome: string;
  avaliar(agoraMs: number): Promise<void>;
}

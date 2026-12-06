export type CabecalhosDeMensagem = Readonly<Record<string, string>>;
export type TratadorDeMensagem = (conteudo: unknown, cabecalhos: CabecalhosDeMensagem) => Promise<void>;
export type TratadorDeConsulta = (pedido: unknown, cabecalhos: CabecalhosDeMensagem) => Promise<unknown>;

export interface BarramentoDeMensagens {
  conectar(): Promise<void>;
  publicar(fila: string, conteudo: unknown, cabecalhos?: CabecalhosDeMensagem): Promise<void>;
  consumir(fila: string, tratador: TratadorDeMensagem): Promise<void>;
  responder(fila: string, tratador: TratadorDeConsulta): Promise<void>;
  consultar(fila: string, pedido: unknown, timeoutMs: number, cabecalhos?: CabecalhosDeMensagem): Promise<unknown>;
  verificar(): Promise<boolean>;
  encerrar(): Promise<void>;
}

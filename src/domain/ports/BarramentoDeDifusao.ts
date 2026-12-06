import type { BarramentoDeMensagens, CabecalhosDeMensagem, TratadorDeMensagem } from './BarramentoDeMensagens';

export interface BarramentoDeDifusao {
  publicarDifusao(canal: string, conteudo: unknown, cabecalhos?: CabecalhosDeMensagem): Promise<void>;
  assinarDifusao(canal: string, tratador: TratadorDeMensagem): Promise<void>;
}

export type BarramentoCompleto = BarramentoDeMensagens & BarramentoDeDifusao;

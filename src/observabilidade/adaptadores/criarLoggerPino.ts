import pino, { type DestinationStream, type Logger } from 'pino';
import type { Correlacao } from '../Correlacao';
import type { Rastreador } from '../Rastreador';

export interface OpcoesLoggerPino {
  readonly servico: string;
  readonly nivel: string;
  readonly correlacao: Correlacao;
  readonly rastreador: Rastreador;
  readonly destino?: DestinationStream;
}

export function criarLoggerPino(opcoes: OpcoesLoggerPino): Logger {
  const configuracao = {
    level: opcoes.nivel,
    messageKey: 'mensagem',
    base: { servico: opcoes.servico },
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    formatters: { level: (rotulo: string) => ({ nivel: rotulo }) },
    mixin: () => {
      const rastreio = opcoes.rastreador.atual();
      return { correlacaoId: opcoes.correlacao.atual() ?? null, traceId: rastreio?.traceId ?? null, spanId: rastreio?.spanId ?? null };
    },
  };
  return opcoes.destino ? pino(configuracao, opcoes.destino) : pino(configuracao);
}

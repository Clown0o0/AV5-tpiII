import type { FastifyBaseLogger } from 'fastify';
import type { Correlacao } from './Correlacao';
import type { Metricas } from './Metricas';
import type { Rastreador } from './Rastreador';

export interface Observabilidade {
  readonly metricas: Metricas;
  readonly rastreador: Rastreador;
  readonly correlacao: Correlacao;
  readonly logger?: FastifyBaseLogger;
}

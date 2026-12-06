import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { InstrumentacaoHttp } from './InstrumentacaoHttp';
import type { Observabilidade } from './Observabilidade';

export type OpcoesExtrasDoFastify = Pick<FastifyServerOptions, 'frameworkErrors'>;

export function criarFastify(
  observabilidade: Observabilidade | undefined,
  logger: FastifyServerOptions['logger'],
  extras: OpcoesExtrasDoFastify = {},
): FastifyInstance {
  const app = observabilidade?.logger ? Fastify({ ...extras, loggerInstance: observabilidade.logger, disableRequestLogging: true }) : Fastify({ ...extras, logger: logger ?? false });
  if (observabilidade) new InstrumentacaoHttp(observabilidade).registrar(app);
  return app;
}

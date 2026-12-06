import type { AsyncLocalStorage } from 'node:async_hooks';
import { SpanStatusCode, type Context, type Span } from '@opentelemetry/api';
import type { AtributosDeSpan, IdentificacaoDoRastreio, SpanEmAndamento } from '../Rastreador';

export class SpanOpenTelemetry implements SpanEmAndamento {
  constructor(
    private readonly span: Span,
    private readonly contexto: Context,
    private readonly contextos: AsyncLocalStorage<Context>,
  ) {}

  get identificacao(): IdentificacaoDoRastreio {
    const { traceId, spanId } = this.span.spanContext();
    return { traceId, spanId };
  }

  dentro<T>(acao: () => T): T {
    return this.contextos.run(this.contexto, acao);
  }

  atribuir(atributos: AtributosDeSpan): void {
    this.span.setAttributes(atributos);
  }

  falhar(erro: unknown): void {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    this.span.recordException(erro instanceof Error ? erro : mensagem);
    this.span.setStatus({ code: SpanStatusCode.ERROR, message: mensagem });
  }

  finalizar(): void {
    this.span.end();
  }
}

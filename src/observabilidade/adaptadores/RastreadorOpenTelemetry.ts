import { AsyncLocalStorage } from 'node:async_hooks';
import { isSpanContextValid, ROOT_CONTEXT, SpanKind, trace, type Context, type TextMapGetter, type TextMapSetter, type Tracer } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BasicTracerProvider, ParentBasedSampler, type SpanProcessor } from '@opentelemetry/sdk-trace-base';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';
import type { CabecalhosDePropagacao, IdentificacaoDoRastreio, OpcoesDeSpan, Rastreador, SpanEmAndamento, TipoDeSpan } from '../Rastreador';
import { AmostradorAjustavel } from './AmostradorAjustavel';
import { SpanOpenTelemetry } from './SpanOpenTelemetry';

export interface OpcoesRastreadorOpenTelemetry {
  readonly servico: string;
  readonly amostragem: number;
  readonly processadores: readonly SpanProcessor[];
}

const TIPOS: Readonly<Record<TipoDeSpan, SpanKind>> = {
  servidor: SpanKind.SERVER,
  cliente: SpanKind.CLIENT,
  produtor: SpanKind.PRODUCER,
  consumidor: SpanKind.CONSUMER,
  interno: SpanKind.INTERNAL,
};

const LEITOR: TextMapGetter<CabecalhosDePropagacao> = {
  keys: (cabecalhos) => Object.keys(cabecalhos),
  get: (cabecalhos, chave) => cabecalhos[chave],
};

const ESCRITOR: TextMapSetter<Record<string, string>> = {
  set: (cabecalhos, chave, valor) => {
    cabecalhos[chave] = valor;
  },
};

export class RastreadorOpenTelemetry implements Rastreador {
  private readonly contextos = new AsyncLocalStorage<Context>();
  private readonly propagador = new W3CTraceContextPropagator();
  private readonly amostrador: AmostradorAjustavel;
  private readonly provedor: BasicTracerProvider;
  private readonly tracer: Tracer;

  constructor(opcoes: OpcoesRastreadorOpenTelemetry) {
    this.amostrador = new AmostradorAjustavel(opcoes.amostragem);
    this.provedor = new BasicTracerProvider({
      resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: opcoes.servico }),
      sampler: new ParentBasedSampler({ root: this.amostrador }),
      spanProcessors: [...opcoes.processadores],
    });
    this.tracer = this.provedor.getTracer('cinebridge');
  }

  get amostragem(): number {
    return this.amostrador.taxa;
  }

  iniciar(nome: string, opcoes: OpcoesDeSpan): SpanEmAndamento {
    const pai = opcoes.origem ? this.propagador.extract(ROOT_CONTEXT, opcoes.origem, LEITOR) : this.contextoAtual();
    const span = this.tracer.startSpan(nome, { kind: TIPOS[opcoes.tipo], ...(opcoes.atributos ? { attributes: opcoes.atributos } : {}) }, pai);
    return new SpanOpenTelemetry(span, trace.setSpan(pai, span), this.contextos);
  }

  propagar(): CabecalhosDePropagacao {
    const cabecalhos: Record<string, string> = {};
    this.propagador.inject(this.contextoAtual(), cabecalhos, ESCRITOR);
    return cabecalhos;
  }

  atual(): IdentificacaoDoRastreio | undefined {
    const contexto = trace.getSpanContext(this.contextoAtual());
    if (!contexto || !isSpanContextValid(contexto)) return undefined;
    return { traceId: contexto.traceId, spanId: contexto.spanId };
  }

  definirAmostragem(taxa: number): void {
    this.amostrador.definir(taxa);
  }

  async encerrar(): Promise<void> {
    await this.provedor.shutdown().catch(() => undefined);
  }

  private contextoAtual(): Context {
    return this.contextos.getStore() ?? ROOT_CONTEXT;
  }
}

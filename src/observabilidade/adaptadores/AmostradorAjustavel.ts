import type { Context } from '@opentelemetry/api';
import { TraceIdRatioBasedSampler, type Sampler, type SamplingResult } from '@opentelemetry/sdk-trace-base';

export class AmostradorAjustavel implements Sampler {
  private delegado: TraceIdRatioBasedSampler;
  private _taxa: number;

  constructor(taxa: number) {
    this._taxa = taxa;
    this.delegado = new TraceIdRatioBasedSampler(taxa);
  }

  get taxa(): number {
    return this._taxa;
  }

  definir(taxa: number): void {
    this._taxa = taxa;
    this.delegado = new TraceIdRatioBasedSampler(taxa);
  }

  shouldSample(contexto: Context, traceId: string): SamplingResult {
    return this.delegado.shouldSample(contexto, traceId);
  }

  toString(): string {
    return `AmostradorAjustavel{${this._taxa}}`;
  }
}

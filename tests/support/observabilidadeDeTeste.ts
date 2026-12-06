import { Writable } from 'node:stream';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { Registry } from 'prom-client';
import { criarLoggerPino } from '../../src/observabilidade/adaptadores/criarLoggerPino';
import { MetricasPrometheus } from '../../src/observabilidade/adaptadores/MetricasPrometheus';
import { RastreadorOpenTelemetry } from '../../src/observabilidade/adaptadores/RastreadorOpenTelemetry';
import { CorrelacaoAssincrona } from '../../src/observabilidade/CorrelacaoAssincrona';
import type { Observabilidade } from '../../src/observabilidade/Observabilidade';

export class DestinoEmMemoria extends Writable {
  readonly linhas: Array<Record<string, unknown>> = [];

  override _write(pedaco: Buffer, _codificacao: string, concluir: (erro?: Error | null) => void): void {
    for (const linha of pedaco.toString('utf8').split('\n')) {
      if (linha.trim() !== '') this.linhas.push(JSON.parse(linha));
    }
    concluir();
  }
}

export interface ObservabilidadeDeTeste extends Observabilidade {
  readonly registro: Registry;
  readonly destino: DestinoEmMemoria;
  readonly rastreador: RastreadorOpenTelemetry;
}

export function observabilidadeDeTeste(servico: string, exportador: InMemorySpanExporter, nivel = 'info'): ObservabilidadeDeTeste {
  const registro = new Registry();
  const destino = new DestinoEmMemoria();
  const rastreador = new RastreadorOpenTelemetry({ servico: `cinebridge-${servico}`, amostragem: 1, processadores: [new SimpleSpanProcessor(exportador)] });
  const correlacao = new CorrelacaoAssincrona();
  const metricas = new MetricasPrometheus({ registro, servico, coletarPadrao: false });
  return { registro, destino, rastreador, correlacao, metricas, logger: criarLoggerPino({ servico, nivel, correlacao, rastreador, destino }) };
}

export function valorDaMetrica(corpo: string, nome: string, rotulos: Readonly<Record<string, string>> = {}): number | undefined {
  for (const linha of corpo.split('\n')) {
    const partes = /^([a-zA-Z_:][\w:]*)(?:\{(.*)\})? (\S+)$/.exec(linha);
    if (!partes || partes[1] !== nome) continue;
    const pares = new Map([...(partes[2] ?? '').matchAll(/(\w+)="([^"]*)"/g)].map((par) => [par[1], par[2]]));
    if (Object.entries(rotulos).every(([chave, valor]) => pares.get(chave) === valor)) return Number(partes[3]);
  }
  return undefined;
}

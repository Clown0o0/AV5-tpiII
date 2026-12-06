import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { BatchSpanProcessor, type SpanProcessor } from '@opentelemetry/sdk-trace-base';
import type { DestinationStream } from 'pino';
import { Registry } from 'prom-client';
import { criarLoggerPino } from '../observabilidade/adaptadores/criarLoggerPino';
import { MetricasPrometheus } from '../observabilidade/adaptadores/MetricasPrometheus';
import { RastreadorOpenTelemetry } from '../observabilidade/adaptadores/RastreadorOpenTelemetry';
import { CorrelacaoAssincrona } from '../observabilidade/CorrelacaoAssincrona';
import type { Observabilidade } from '../observabilidade/Observabilidade';
import { AMOSTRAGEM_PADRAO, type ConfiguracaoDeObservabilidade, type NivelDeLog } from './configuracao';

export interface OpcoesDeObservabilidade {
  readonly servico: string;
  readonly nivelLog: NivelDeLog;
  readonly configuracao: Pick<ConfiguracaoDeObservabilidade, 'otlpEndpoint' | 'amostragem'>;
  readonly destinoDosLogs?: DestinationStream;
}

const PRAZO_DE_EXPORTACAO_MS = 2000;

export function criarObservabilidade(opcoes: OpcoesDeObservabilidade): Observabilidade {
  const metricas = new MetricasPrometheus({ registro: new Registry(), servico: opcoes.servico });
  const rastreador = new RastreadorOpenTelemetry({
    servico: `cinebridge-${opcoes.servico}`,
    amostragem: opcoes.configuracao.amostragem,
    processadores: processadoresPara(opcoes.configuracao.otlpEndpoint),
  });
  const correlacao = new CorrelacaoAssincrona();
  const logger = criarLoggerPino({
    servico: opcoes.servico,
    nivel: opcoes.nivelLog,
    correlacao,
    rastreador,
    ...(opcoes.destinoDosLogs ? { destino: opcoes.destinoDosLogs } : {}),
  });
  return { metricas, rastreador, correlacao, logger };
}

export function observabilidadeSemExportacao(servico: string): Observabilidade {
  return {
    metricas: new MetricasPrometheus({ registro: new Registry(), servico }),
    rastreador: new RastreadorOpenTelemetry({ servico: `cinebridge-${servico}`, amostragem: AMOSTRAGEM_PADRAO, processadores: [] }),
    correlacao: new CorrelacaoAssincrona(),
  };
}

function processadoresPara(endpoint: string | undefined): SpanProcessor[] {
  if (endpoint === undefined) return [];
  const url = `${endpoint.replace(/\/+$/, '')}/v1/traces`;
  return [new BatchSpanProcessor(new OTLPTraceExporter({ url, timeoutMillis: PRAZO_DE_EXPORTACAO_MS }))];
}

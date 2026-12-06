import { collectDefaultMetrics, Counter, Gauge, Histogram, type Registry } from 'prom-client';
import type { Contador, DefinicaoDeHistograma, DefinicaoDeMetrica, Histograma, Medidor, Metricas, RotulosDeMetrica } from '../Metricas';

export interface OpcoesMetricasPrometheus {
  readonly registro: Registry;
  readonly servico: string;
  readonly coletarPadrao?: boolean;
}

const SEM_ROTULOS: RotulosDeMetrica = {};

export class MetricasPrometheus implements Metricas {
  private readonly registro: Registry;

  constructor(opcoes: OpcoesMetricasPrometheus) {
    this.registro = opcoes.registro;
    this.registro.setDefaultLabels({ servico: opcoes.servico });
    if (opcoes.coletarPadrao ?? true) collectDefaultMetrics({ register: this.registro });
  }

  get tipoDeConteudo(): string {
    return this.registro.contentType;
  }

  contador(definicao: DefinicaoDeMetrica): Contador {
    const contador = new Counter({ name: definicao.nome, help: definicao.ajuda, labelNames: [...(definicao.rotulos ?? [])], registers: [this.registro] });
    return { incrementar: (rotulos = SEM_ROTULOS, valor = 1) => contador.inc({ ...rotulos }, valor) };
  }

  histograma(definicao: DefinicaoDeHistograma): Histograma {
    const histograma = new Histogram({
      name: definicao.nome,
      help: definicao.ajuda,
      labelNames: [...(definicao.rotulos ?? [])],
      registers: [this.registro],
      ...(definicao.faixas ? { buckets: [...definicao.faixas] } : {}),
    });
    return { observar: (valor, rotulos = SEM_ROTULOS) => histograma.observe({ ...rotulos }, valor) };
  }

  medidor(definicao: DefinicaoDeMetrica): Medidor {
    const medidor = new Gauge({ name: definicao.nome, help: definicao.ajuda, labelNames: [...(definicao.rotulos ?? [])], registers: [this.registro] });
    return { definir: (valor, rotulos = SEM_ROTULOS) => medidor.set({ ...rotulos }, valor), zerar: () => medidor.reset() };
  }

  exportar(): Promise<string> {
    return this.registro.metrics();
  }
}

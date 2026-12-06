import { lista, objeto, texto } from '../../mensageria/leitorJson';
import type { AmostraDeMetrica, FonteDeMetricas } from '../FonteDeMetricas';

export interface RespostaHttp {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export type BuscadorHttp = (url: string, opcoes: { signal: AbortSignal }) => Promise<RespostaHttp>;

const PRAZO_PADRAO_MS = 5000;

export class FonteDeMetricasPrometheus implements FonteDeMetricas {
  private readonly base: string;

  constructor(
    url: string,
    private readonly buscar: BuscadorHttp = (endereco, opcoes) => fetch(endereco, opcoes),
    private readonly prazoMs = PRAZO_PADRAO_MS,
  ) {
    this.base = url.replace(/\/+$/, '');
  }

  async consultar(consulta: string): Promise<readonly AmostraDeMetrica[]> {
    const resposta = await this.buscar(`${this.base}/api/v1/query?query=${encodeURIComponent(consulta)}`, { signal: AbortSignal.timeout(this.prazoMs) });
    if (!resposta.ok) throw new Error(`Prometheus respondeu HTTP ${resposta.status}`);
    return lerResultado(await resposta.json());
  }

  async verificar(): Promise<boolean> {
    try {
      return (await this.buscar(`${this.base}/-/ready`, { signal: AbortSignal.timeout(this.prazoMs) })).ok;
    } catch {
      return false;
    }
  }
}

function lerResultado(corpo: unknown): readonly AmostraDeMetrica[] {
  const resposta = objeto(corpo, 'resposta do Prometheus');
  if (texto(resposta, 'status') !== 'success') throw new Error('Prometheus não executou a consulta');
  const dados = objeto(resposta.data, 'data');
  const tipo = texto(dados, 'resultType');
  if (tipo === 'scalar') return [{ rotulos: {}, valor: valorDe(dados.result) }];
  if (tipo !== 'vector') throw new Error(`Tipo de resultado não suportado: ${tipo}`);
  return lista(dados.result, 'result').map((item) => {
    const amostra = objeto(item, 'amostra');
    const rotulos = Object.fromEntries(Object.entries(objeto(amostra.metric, 'metric')).filter((par): par is [string, string] => typeof par[1] === 'string'));
    return { rotulos, valor: valorDe(amostra.value) };
  });
}

function valorDe(par: unknown): number {
  const valor = lista(par, 'value')[1];
  return typeof valor === 'string' ? Number(valor) : Number.NaN;
}

import type { FastifyInstance, FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify';
import { CABECALHO_DE_CORRELACAO, correlacaoValida } from './Correlacao';
import type { Contador, Histograma } from './Metricas';
import type { Observabilidade } from './Observabilidade';
import type { CabecalhosDePropagacao, SpanEmAndamento } from './Rastreador';

interface RequisicaoEmAndamento {
  readonly span: SpanEmAndamento;
  readonly inicio: bigint;
  readonly correlacaoId: string;
}

export const ROTA_DE_METRICAS = '/metrics';
export const ROTA_DESCONHECIDA = 'nao-encontrada';
const ROTAS_SEM_LOG: ReadonlySet<string> = new Set([ROTA_DE_METRICAS, '/health']);
const MILISSEGUNDOS_POR_SEGUNDO = 1000;
const CABECALHOS_DE_RASTREIO = ['traceparent', 'tracestate'] as const;
const NANOSSEGUNDOS_POR_SEGUNDO = 1e9;
const STATUS_DE_ERRO = 400;
const STATUS_DE_FALHA = 500;

export class InstrumentacaoHttp {
  private readonly emAndamento = new WeakMap<FastifyRequest, RequisicaoEmAndamento>();
  private readonly requisicoes: Contador;
  private readonly erros: Contador;
  private readonly duracao: Histograma;
  private readonly payload: Histograma;

  constructor(private readonly observabilidade: Observabilidade) {
    const { metricas } = observabilidade;
    const rotulos = ['metodo', 'rota', 'status'];
    this.requisicoes = metricas.contador({ nome: 'cinebridge_http_requisicoes_total', ajuda: 'Requisições HTTP atendidas', rotulos });
    this.erros = metricas.contador({ nome: 'cinebridge_http_erros_total', ajuda: 'Requisições HTTP com status 4xx ou 5xx', rotulos });
    this.duracao = metricas.histograma({
      nome: 'cinebridge_http_requisicao_duracao_segundos',
      ajuda: 'Duração das requisições HTTP por rota',
      rotulos,
      faixas: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10],
    });
    this.payload = metricas.histograma({
      nome: 'cinebridge_http_payload_bytes',
      ajuda: 'Tamanho dos corpos HTTP recebidos e enviados',
      rotulos: ['metodo', 'rota', 'direcao'],
      faixas: [100, 1000, 10000, 100000, 1000000],
    });
  }

  registrar(app: FastifyInstance): void {
    app.addHook('onRequest', (request: FastifyRequest, reply: FastifyReply, done: HookHandlerDoneFunction) => this.aoReceber(request, reply, done));
    app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => this.aoResponder(request, reply));
    app.get(ROTA_DE_METRICAS, async (_request, reply) => {
      const corpo = await this.observabilidade.metricas.exportar();
      return reply.header('content-type', this.observabilidade.metricas.tipoDeConteudo).send(corpo);
    });
  }

  private aoReceber(request: FastifyRequest, reply: FastifyReply, done: HookHandlerDoneFunction): void {
    const { correlacao, rastreador } = this.observabilidade;
    const correlacaoId = correlacaoValida(request.headers[CABECALHO_DE_CORRELACAO]) ?? correlacao.gerar();
    reply.header(CABECALHO_DE_CORRELACAO, correlacaoId);
    const rota = rotaDe(request);
    const span = rastreador.iniciar(`${request.method} ${rota}`, {
      tipo: 'servidor',
      origem: origemDe(request),
      atributos: { 'http.request.method': request.method, 'http.route': rota, 'cinebridge.correlacao_id': correlacaoId },
    });
    this.emAndamento.set(request, { span, inicio: process.hrtime.bigint(), correlacaoId });
    correlacao.executar(correlacaoId, () => span.dentro(() => done()));
  }

  private aoResponder(request: FastifyRequest, reply: FastifyReply): void {
    const andamento = this.emAndamento.get(request);
    const rota = rotaDe(request);
    const status = reply.statusCode;
    const rotulos = { metodo: request.method, rota, status: String(status) };
    this.requisicoes.incrementar(rotulos);
    if (status >= STATUS_DE_ERRO) this.erros.incrementar(rotulos);
    this.observarPayload(request.method, rota, 'requisicao', request.headers['content-length']);
    this.observarPayload(request.method, rota, 'resposta', reply.getHeader('content-length'));
    if (!andamento) return;
    this.emAndamento.delete(request);
    const segundos = Number(process.hrtime.bigint() - andamento.inicio) / NANOSSEGUNDOS_POR_SEGUNDO;
    this.duracao.observar(segundos, rotulos);
    if (!ROTAS_SEM_LOG.has(rota)) {
      const { traceId, spanId } = andamento.span.identificacao;
      request.log.info(
        { metodo: request.method, rota, status, duracaoMs: Math.round(segundos * MILISSEGUNDOS_POR_SEGUNDO), correlacaoId: andamento.correlacaoId, traceId, spanId },
        'requisição concluída',
      );
    }
    andamento.span.atribuir({ 'http.response.status_code': status });
    if (status >= STATUS_DE_FALHA) andamento.span.falhar(`HTTP ${status}`);
    andamento.span.finalizar();
  }

  private observarPayload(metodo: string, rota: string, direcao: string, tamanho: unknown): void {
    const bytes = Number(tamanho);
    if (typeof tamanho !== 'object' && Number.isFinite(bytes) && bytes >= 0) this.payload.observar(bytes, { metodo, rota, direcao });
  }
}

function rotaDe(request: FastifyRequest): string {
  return request.routeOptions.url ?? ROTA_DESCONHECIDA;
}

function origemDe(request: FastifyRequest): CabecalhosDePropagacao {
  const origem: Record<string, string> = {};
  for (const nome of CABECALHOS_DE_RASTREIO) {
    const valor = request.headers[nome];
    if (typeof valor === 'string') origem[nome] = valor;
  }
  return origem;
}

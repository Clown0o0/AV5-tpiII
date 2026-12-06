import { performance } from 'node:perf_hooks';
import type { BarramentoCompleto } from '../domain/ports/BarramentoDeDifusao';
import type { CabecalhosDeMensagem, TratadorDeConsulta, TratadorDeMensagem } from '../domain/ports/BarramentoDeMensagens';
import { CABECALHO_DE_CORRELACAO, correlacaoValida } from '../observabilidade/Correlacao';
import type { Observabilidade } from '../observabilidade/Observabilidade';
import { rastrear } from '../observabilidade/rastrear';
import type { TipoDeSpan } from '../observabilidade/Rastreador';
import type { LoggerDeServico } from './LoggerDeServico';

const SEM_CABECALHOS: CabecalhosDeMensagem = {};

export class BarramentoObservavel implements BarramentoCompleto {
  constructor(
    private readonly interno: BarramentoCompleto,
    private readonly observabilidade: Observabilidade,
    private readonly logger: LoggerDeServico,
  ) {}

  conectar(): Promise<void> {
    return this.interno.conectar();
  }

  publicar(fila: string, conteudo: unknown, cabecalhos: CabecalhosDeMensagem = SEM_CABECALHOS): Promise<void> {
    return this.emSpan(`publicar ${fila}`, 'produtor', fila, () => this.interno.publicar(fila, conteudo, this.comContexto(cabecalhos)));
  }

  consultar(fila: string, pedido: unknown, timeoutMs: number, cabecalhos: CabecalhosDeMensagem = SEM_CABECALHOS): Promise<unknown> {
    return this.emSpan(`consultar ${fila}`, 'cliente', fila, () => this.interno.consultar(fila, pedido, timeoutMs, this.comContexto(cabecalhos)));
  }

  publicarDifusao(canal: string, conteudo: unknown, cabecalhos: CabecalhosDeMensagem = SEM_CABECALHOS): Promise<void> {
    return this.emSpan(`difundir ${canal}`, 'produtor', canal, () => this.interno.publicarDifusao(canal, conteudo, this.comContexto(cabecalhos)));
  }

  assinarDifusao(canal: string, tratador: TratadorDeMensagem): Promise<void> {
    return this.interno.assinarDifusao(canal, (conteudo, cabecalhos) => this.receber(`assinar ${canal}`, 'consumidor', canal, cabecalhos, () => tratador(conteudo, cabecalhos)));
  }

  consumir(fila: string, tratador: TratadorDeMensagem): Promise<void> {
    return this.interno.consumir(fila, (conteudo, cabecalhos) => this.receber(`consumir ${fila}`, 'consumidor', fila, cabecalhos, () => tratador(conteudo, cabecalhos)));
  }

  responder(fila: string, tratador: TratadorDeConsulta): Promise<void> {
    return this.interno.responder(fila, (pedido, cabecalhos) => this.receber(`atender ${fila}`, 'servidor', fila, cabecalhos, () => tratador(pedido, cabecalhos)));
  }

  verificar(): Promise<boolean> {
    return this.interno.verificar();
  }

  encerrar(): Promise<void> {
    return this.interno.encerrar();
  }

  private emSpan<T>(nome: string, tipo: TipoDeSpan, fila: string, acao: () => Promise<T>): Promise<T> {
    return rastrear(this.observabilidade.rastreador, nome, { tipo, atributos: atributosDaFila(fila) }, acao);
  }

  private receber<T>(nome: string, tipo: TipoDeSpan, fila: string, cabecalhos: CabecalhosDeMensagem, acao: () => Promise<T>): Promise<T> {
    const { correlacao, rastreador } = this.observabilidade;
    const correlacaoId = correlacaoValida(cabecalhos[CABECALHO_DE_CORRELACAO]) ?? correlacao.gerar();
    return correlacao.executar(correlacaoId, () =>
      rastrear(rastreador, nome, { tipo, origem: cabecalhos, atributos: atributosDaFila(fila) }, async () => {
        const inicio = performance.now();
        const resultado = await acao();
        this.logger.info({ fila, duracaoMs: Math.round(performance.now() - inicio) }, 'mensagem tratada');
        return resultado;
      }),
    );
  }

  private comContexto(cabecalhos: CabecalhosDeMensagem): CabecalhosDeMensagem {
    const correlacaoId = this.observabilidade.correlacao.atual();
    return {
      ...cabecalhos,
      ...this.observabilidade.rastreador.propagar(),
      ...(correlacaoId !== undefined ? { [CABECALHO_DE_CORRELACAO]: correlacaoId } : {}),
    };
  }
}

function atributosDaFila(fila: string): Readonly<Record<string, string>> {
  return { 'messaging.system': 'rabbitmq', 'messaging.destination.name': fila };
}

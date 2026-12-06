import type { BarramentoCompleto } from '../domain/ports/BarramentoDeDifusao';
import type { FastifyServerOptions } from 'fastify';
import type { OpcoesDeRetentativa } from '../compartilhado/comRetentativas';
import type { NotificacaoRepository } from '../domain/ports/NotificacaoRepository';
import { BarramentoObservavel } from '../mensageria/BarramentoObservavel';
import { CANAIS_DE_GOVERNANCA, FILAS } from '../mensageria/filas';
import type { Observabilidade } from '../observabilidade/Observabilidade';
import { ObservadorMedido } from '../notificacoes/ObservadorMedido';
import type { LoggerDeServico } from '../mensageria/LoggerDeServico';
import { AlertaPersistidoObservador } from '../notificacoes/AlertaPersistidoObservador';
import { CentralDeNotificacoes } from '../notificacoes/CentralDeNotificacoes';
import { ConsumidorDeEventos } from '../notificacoes/ConsumidorDeEventos';
import { EmailSimuladoObservador } from '../notificacoes/EmailSimuladoObservador';
import { MensagemInternaSimuladaObservador } from '../notificacoes/MensagemInternaSimuladaObservador';
import type { RecursoDeBanco } from '../repositories/BancoPrisma';
import { construirAppDeSaude } from '../saude/construirAppDeSaude';
import { VerificadorDeSaude } from '../saude/VerificadorDeSaude';
import { ConsumidorDeGovernanca } from '../configuracao-dinamica/ConsumidorDeGovernanca';
import { CicloDeVidaDoServico } from './CicloDeVidaDoServico';
import { AJUSTES_PADRAO, montarConfiguracaoDinamica, valoresBase, type AjustesIniciais } from './configuracaoDinamica';
import { observabilidadeSemExportacao } from './observabilidade';

export interface InfraestruturaDeNotificacoes {
  banco: RecursoDeBanco;
  notificacoes: NotificacaoRepository;
  criarBarramento: (logger: LoggerDeServico) => BarramentoCompleto;
  logger?: FastifyServerOptions['logger'];
  retentativas?: Partial<OpcoesDeRetentativa>;
  observabilidade?: Observabilidade;
  ajustes?: AjustesIniciais;
}

export const FILAS_DE_EVENTOS: readonly string[] = [FILAS.EVENTOS_PROJETOS, FILAS.EVENTOS_RECOMENDACOES];

export function comporNotificacoes(infra: InfraestruturaDeNotificacoes): CicloDeVidaDoServico {
  const observabilidade = infra.observabilidade ?? observabilidadeSemExportacao('notificacoes');
  const app = construirAppDeSaude(
    new VerificadorDeSaude({ banco: () => infra.banco.verificar(), mensageria: () => barramento.verificar() }),
    infra.logger,
    observabilidade,
  );
  const barramento = new BarramentoObservavel(infra.criarBarramento(app.log), observabilidade, app.log);
  const entregas = observabilidade.metricas.contador({
    nome: 'cinebridge_notificacoes_entregas_total',
    ajuda: 'Entregas de notificação por canal e resultado',
    rotulos: ['canal', 'resultado'],
  });
  const central = new CentralDeNotificacoes()
    .adicionar(new AlertaPersistidoObservador(infra.notificacoes))
    .adicionar(new ObservadorMedido(new EmailSimuladoObservador(app.log), 'email', entregas))
    .adicionar(new ObservadorMedido(new MensagemInternaSimuladaObservador(app.log), 'mensagem-interna', entregas));
  const consumidor = new ConsumidorDeEventos(barramento, central);
  const governanca = new ConsumidorDeGovernanca(
    barramento,
    CANAIS_DE_GOVERNANCA.notificacoes,
    montarConfiguracaoDinamica(valoresBase(infra.ajustes ?? AJUSTES_PADRAO, false), observabilidade, app.log),
  );
  return new CicloDeVidaDoServico({
    nome: 'notificacoes',
    app,
    banco: infra.banco,
    barramento,
    aoIniciar: async () => {
      await consumidor.iniciar(FILAS_DE_EVENTOS);
      await governanca.iniciar();
    },
    aoEncerrar: () => observabilidade.rastreador.encerrar(),
    ...(infra.retentativas ? { retentativas: infra.retentativas } : {}),
  });
}

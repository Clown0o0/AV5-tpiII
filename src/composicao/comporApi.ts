import type { BarramentoCompleto } from '../domain/ports/BarramentoDeDifusao';
import type { FastifyBaseLogger, FastifyServerOptions } from 'fastify';
import { AdaptadorPorMensagens } from '../adaptadores/profissional/AdaptadorPorMensagens';
import { construirApp } from '../app';
import type { OpcoesDeRetentativa } from '../compartilhado/comRetentativas';
import type { BarramentoDeMensagens } from '../domain/ports/BarramentoDeMensagens';
import type { ConviteRepository } from '../domain/ports/ConviteRepository';
import type { RecomendacaoRepository } from '../domain/ports/RecomendacaoRepository';
import { AuditoriaObservador } from '../events/observadores/AuditoriaObservador';
import { FinalizacaoDeProjetoObservador } from '../events/observadores/FinalizacaoDeProjetoObservador';
import { PublicadorEmFilaObservador } from '../events/observadores/PublicadorEmFilaObservador';
import { RecomendacaoEventEmitter } from '../events/RecomendacaoEventEmitter';
import { RegistroFabricas } from '../factories/RegistroFabricas';
import { MetricasDeNegocioObservador } from '../events/observadores/MetricasDeNegocioObservador';
import { BarramentoObservavel } from '../mensageria/BarramentoObservavel';
import { ClienteRpc } from '../mensageria/ClienteRpc';
import type { Observabilidade } from '../observabilidade/Observabilidade';
import { CANAIS_DE_GOVERNANCA, FILAS } from '../mensageria/filas';
import { ConsumidorDeGovernanca } from '../configuracao-dinamica/ConsumidorDeGovernanca';
import { CatalogoComEstrategiaForcada } from '../strategies/CatalogoComEstrategiaForcada';
import { RegistroEstrategias } from '../strategies/RegistroEstrategias';
import type { LoggerDeServico } from '../mensageria/LoggerDeServico';
import type { RecursoDeBanco } from '../repositories/BancoPrisma';
import { ProjetoRepositoryPorMensagens } from '../repositories/ProjetoRepositoryPorMensagens';
import { RepositorioDeProjetosComposto } from '../repositories/RepositorioDeProjetosComposto';
import { VerificadorDeSaude } from '../saude/VerificadorDeSaude';
import type { OpcoesFonteResiliente } from '../services/FonteProfissionaisResiliente';
import type { Relogio } from '../services/contratos';
import type { SistemaRecomendacao } from '../services/SistemaRecomendacao';
import { MetricasDecorator } from '../strategies/decoradores/MetricasDecorator';
import { PoliticaDeDecoradores } from '../strategies/decoradores/PoliticaDeDecoradores';
import { RastreioDecorator } from '../strategies/decoradores/RastreioDecorator';
import { RecomendadorBase } from '../strategies/decoradores/RecomendadorBase';
import { CompatibilidadeEquipeVisitor } from '../visitors/CompatibilidadeEquipeVisitor';
import { RegistroDeAuditoriaNoLogger } from '../strategies/decoradores/RegistroDeAuditoriaNoLogger';
import { CicloDeVidaDoServico } from './CicloDeVidaDoServico';
import { AMOSTRAGEM_PADRAO, COMISSAO_PLATAFORMA_PADRAO, type Configuracao, type ConfiguracaoDeMensageria } from './configuracao';
import { montarConfiguracaoDinamica, valoresBase } from './configuracaoDinamica';
import { criarInstrumentosDaApi } from './instrumentosDaApi';
import { observabilidadeSemExportacao } from './observabilidade';
import { criarSistemaRecomendacao } from './criarSistemaRecomendacao';

export interface InfraestruturaDaApi {
  configuracao: Configuracao;
  mensageria: ConfiguracaoDeMensageria;
  banco: RecursoDeBanco;
  recomendacoes: RecomendacaoRepository & ConviteRepository;
  criarBarramento: (logger: LoggerDeServico) => BarramentoCompleto;
  logger?: FastifyServerOptions['logger'];
  relogio?: Relogio;
  retentativas?: Partial<OpcoesDeRetentativa>;
  observabilidade?: Observabilidade;
  comissaoPlataforma?: number;
  amostragem?: number;
}

export function comporApi(infra: InfraestruturaDaApi): CicloDeVidaDoServico {
  let montado: MontagemDaApi | undefined;
  const observabilidade = infra.observabilidade ?? observabilidadeSemExportacao('api');
  const app = construirApp({
    observabilidade,
    logger: infra.logger ?? { level: infra.configuracao.nivelLog },
    saude: new VerificadorDeSaude({ banco: () => infra.banco.verificar(), mensageria: () => barramento.verificar() }),
    montarServico: (logger) => {
      montado = montarApi(infra, logger, observabilidade);
      return montado.servico;
    },
  });
  const { servico, eventos, barramento, governanca } = exigirMontagem(montado);
  return new CicloDeVidaDoServico({
    nome: 'api',
    app,
    banco: infra.banco,
    barramento,
    aoIniciar: async () => {
      await servico.iniciarCatalogo();
      await governanca.iniciar();
    },
    aoEncerrar: async () => {
      servico.encerrarCatalogo();
      await eventos.aguardarPendentes();
      await observabilidade.rastreador.encerrar();
    },
    ...(infra.retentativas ? { retentativas: infra.retentativas } : {}),
  });
}

interface MontagemDaApi {
  servico: SistemaRecomendacao;
  eventos: RecomendacaoEventEmitter;
  barramento: BarramentoDeMensagens;
  governanca: ConsumidorDeGovernanca;
}

function montarApi(infra: InfraestruturaDaApi, logger: FastifyBaseLogger, observabilidade: Observabilidade): MontagemDaApi {
  const { configuracao, mensageria } = infra;
  const barramento = new BarramentoObservavel(infra.criarBarramento(logger), observabilidade, logger);
  const instrumentos = criarInstrumentosDaApi(observabilidade.metricas);
  const politica = new PoliticaDeDecoradores(configuracao.decoradores, configuracao.decoradoresPorProdutor);
  const ajustes = { nivelLog: configuracao.nivelLog, amostragem: infra.amostragem ?? AMOSTRAGEM_PADRAO };
  const dinamica = montarConfiguracaoDinamica(valoresBase(ajustes, configuracao.decoradores.includes('cache')), observabilidade, logger, {
    politica,
    pilhaBase: configuracao.decoradores,
  });
  const fabricas = RegistroFabricas.padrao({ logger });
  const projetos = new ProjetoRepositoryPorMensagens(new ClienteRpc(barramento, FILAS.CONSULTA_PROJETOS, mensageria.mensagensTimeoutMs), fabricas);
  const eventos = new RecomendacaoEventEmitter((erro, evento, observador) => logger.error({ err: erro, evento, observador }, 'falha em observador')).registrar(
    new AuditoriaObservador(logger),
    new PublicadorEmFilaObservador(barramento, FILAS.EVENTOS_RECOMENDACOES),
    new FinalizacaoDeProjetoObservador(projetos),
    new MetricasDeNegocioObservador(instrumentos.negocio, infra.comissaoPlataforma ?? COMISSAO_PLATAFORMA_PADRAO, () => new CompatibilidadeEquipeVisitor()),
    ...fabricas.todas().map((fabrica) => fabrica.criarNotificador()),
  );
  const servico = criarSistemaRecomendacao({
    projetos: new RepositorioDeProjetosComposto(projetos, infra.recomendacoes),
    eventos,
    fabricas,
    provedores: configuracao.provedores,
    adaptadores: { profissional: new AdaptadorPorMensagens(new ClienteRpc(barramento, FILAS.CONSULTA_PROFISSIONAIS, mensageria.mensagensTimeoutMs)) },
    estrategias: new CatalogoComEstrategiaForcada(RegistroEstrategias.padrao(), dinamica),
    politicaDeDecoradores: politica,
    nivelDeCompressao: () => dinamica.nivelDeCompressao(),
    registroDeAuditoria: new RegistroDeAuditoriaNoLogger(logger),
    opcoesFonte: opcoesDaFonte(logger, configuracao),
    opcoesCache: { parametros: dinamica, registrarConsulta: (acerto) => instrumentos.consultasAoCache.incrementar({ resultado: acerto ? 'acerto' : 'falha' }) },
    envolverEstrategia: (estrategia) =>
      new MetricasDecorator(new RastreioDecorator(new RecomendadorBase(estrategia), observabilidade.rastreador), instrumentos.duracaoDaEstrategia),
    ...(infra.relogio ? { relogio: infra.relogio } : {}),
  });
  return { servico, eventos, barramento, governanca: new ConsumidorDeGovernanca(barramento, CANAIS_DE_GOVERNANCA.api, dinamica) };
}

function opcoesDaFonte(logger: FastifyBaseLogger, configuracao: Configuracao): Partial<OpcoesFonteResiliente> {
  return {
    timeoutMs: configuracao.profissionaisTimeoutMs,
    ttlMs: configuracao.catalogoTtlMs,
    aoFalhar: (erro, operacao) => logger.warn({ err: erro, operacao }, 'serviço de profissionais indisponível; usando fallback'),
  };
}

function exigirMontagem<T>(montado: T | undefined): T {
  if (montado === undefined) throw new TypeError('A API não montou o sistema de recomendação');
  return montado;
}

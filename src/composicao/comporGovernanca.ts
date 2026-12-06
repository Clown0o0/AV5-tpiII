import type { FastifyServerOptions } from 'fastify';
import type { OpcoesDeRetentativa } from '../compartilhado/comRetentativas';
import type { BarramentoCompleto } from '../domain/ports/BarramentoDeDifusao';
import { PublicadorDeConfiguracaoPorMensagens } from '../governanca/adaptadores/PublicadorDeConfiguracaoPorMensagens';
import { AuditoriaDeGovernanca } from '../governanca/AuditoriaDeGovernanca';
import { CicloDeGovernanca } from '../governanca/CicloDeGovernanca';
import type { ControladorDeContainers } from '../governanca/ControladorDeContainers';
import { EstadoDesejadoDosServicos } from '../governanca/EstadoDesejadoDosServicos';
import type { FonteDeMetricas } from '../governanca/FonteDeMetricas';
import { RegraDeCache } from '../governanca/regras/RegraDeCache';
import { RegraDeLatencia } from '../governanca/regras/RegraDeLatencia';
import { RegraDeReplicas } from '../governanca/regras/RegraDeReplicas';
import { RegraDeVolume } from '../governanca/regras/RegraDeVolume';
import { BarramentoObservavel } from '../mensageria/BarramentoObservavel';
import type { LoggerDeServico } from '../mensageria/LoggerDeServico';
import type { Observabilidade } from '../observabilidade/Observabilidade';
import { construirAppDeSaude } from '../saude/construirAppDeSaude';
import { VerificadorDaGovernanca } from '../saude/VerificadorDaGovernanca';
import { CicloDeVidaDoServico } from './CicloDeVidaDoServico';
import type { ConfiguracaoDaGovernanca } from './configuracaoDaGovernanca';
import { observabilidadeSemExportacao } from './observabilidade';

export interface InfraestruturaDaGovernanca {
  configuracao: ConfiguracaoDaGovernanca;
  fonte: FonteDeMetricas;
  controlador: ControladorDeContainers;
  criarBarramento: (logger: LoggerDeServico) => BarramentoCompleto;
  observabilidade?: Observabilidade;
  logger?: FastifyServerOptions['logger'];
  relogio?: () => number;
  retentativas?: Partial<OpcoesDeRetentativa>;
}

export function comporGovernanca(infra: InfraestruturaDaGovernanca): CicloDeVidaDoServico {
  const { configuracao, fonte, controlador } = infra;
  const observabilidade = infra.observabilidade ?? observabilidadeSemExportacao('governanca');
  const app = construirAppDeSaude(
    new VerificadorDaGovernanca({ mensageria: () => barramento.verificar(), prometheus: () => fonte.verificar() }),
    infra.logger,
    observabilidade,
  );
  const barramento = new BarramentoObservavel(infra.criarBarramento(app.log), observabilidade, app.log);
  const relogio = infra.relogio ?? Date.now;
  const auditoria = new AuditoriaDeGovernanca(app.log, observabilidade.metricas);
  const estado = new EstadoDesejadoDosServicos();
  const replicas = observabilidade.metricas.medidor({ nome: 'cinebridge_governanca_replicas', ajuda: 'Réplicas extras ativas por serviço', rotulos: ['servico_alvo'] });
  const regraDeReplicas = new RegraDeReplicas(fonte, controlador, auditoria, replicas, configuracao.replicas);
  const ciclo = new CicloDeGovernanca({
    regras: [
      new RegraDeLatencia(fonte, estado, auditoria, configuracao.latencia),
      new RegraDeCache(fonte, estado, auditoria, configuracao.cache),
      regraDeReplicas,
      new RegraDeVolume(controlador, estado, auditoria, configuracao.volume),
    ],
    estado,
    publicador: new PublicadorDeConfiguracaoPorMensagens(barramento, relogio),
    logger: app.log,
    intervaloMs: configuracao.intervaloMs,
    relogio,
    ciclos: observabilidade.metricas.contador({ nome: 'cinebridge_governanca_ciclos_total', ajuda: 'Ciclos de avaliação executados pela governança' }),
  });
  return new CicloDeVidaDoServico({
    nome: 'governanca',
    app,
    barramento,
    aoIniciar: async () => ciclo.iniciar(),
    aoEncerrar: async () => {
      await ciclo.parar();
      await regraDeReplicas.removerTodas().catch((erro: unknown) => app.log.warn({ err: erro }, 'réplicas não removidas no encerramento'));
      await observabilidade.rastreador.encerrar();
    },
    ...(infra.retentativas ? { retentativas: infra.retentativas } : {}),
  });
}

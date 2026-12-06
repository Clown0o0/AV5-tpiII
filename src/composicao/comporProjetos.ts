import type { BarramentoCompleto } from '../domain/ports/BarramentoDeDifusao';
import type { FastifyServerOptions } from 'fastify';
import type { OpcoesDeRetentativa } from '../compartilhado/comRetentativas';
import type { CadastroDeProjetos } from '../domain/ports/CadastroDeProjetos';
import type { ContagemDeProjetos } from '../domain/ports/ContagemDeProjetos';
import { BarramentoObservavel } from '../mensageria/BarramentoObservavel';
import { AtualizadorPeriodico } from '../observabilidade/AtualizadorPeriodico';
import type { Observabilidade } from '../observabilidade/Observabilidade';
import { MetricasDeProjetos } from '../projetos/MetricasDeProjetos';
import type { CatalogoFabricas } from '../factories/FabricaProjeto';
import { RegistroFabricas } from '../factories/RegistroFabricas';
import { CANAIS_DE_GOVERNANCA, FILAS } from '../mensageria/filas';
import type { LoggerDeServico } from '../mensageria/LoggerDeServico';
import { PublicadorDeEventosIntegrados } from '../mensageria/PublicadorDeEventosIntegrados';
import { ServidorRpc } from '../mensageria/ServidorRpc';
import { OperacoesDeProjetos } from '../projetos/OperacoesDeProjetos';
import type { RecursoDeBanco } from '../repositories/BancoPrisma';
import { construirAppDeSaude } from '../saude/construirAppDeSaude';
import { VerificadorDeSaude } from '../saude/VerificadorDeSaude';
import { ConsumidorDeGovernanca } from '../configuracao-dinamica/ConsumidorDeGovernanca';
import { CicloDeVidaDoServico } from './CicloDeVidaDoServico';
import { AJUSTES_PADRAO, montarConfiguracaoDinamica, valoresBase, type AjustesIniciais } from './configuracaoDinamica';
import { METRICAS_INTERVALO_PADRAO_S } from './configuracao';
import { observabilidadeSemExportacao } from './observabilidade';

export interface InfraestruturaDeProjetos {
  banco: RecursoDeBanco;
  criarCadastro: (fabricas: CatalogoFabricas) => CadastroDeProjetos;
  criarBarramento: (logger: LoggerDeServico) => BarramentoCompleto;
  logger?: FastifyServerOptions['logger'];
  retentativas?: Partial<OpcoesDeRetentativa>;
  observabilidade?: Observabilidade;
  ajustes?: AjustesIniciais;
  contagem?: ContagemDeProjetos;
  metricasIntervaloMs?: number;
}

export function comporProjetos(infra: InfraestruturaDeProjetos): CicloDeVidaDoServico {
  const observabilidade = infra.observabilidade ?? observabilidadeSemExportacao('projetos');
  const app = construirAppDeSaude(
    new VerificadorDeSaude({ banco: () => infra.banco.verificar(), mensageria: () => barramento.verificar() }),
    infra.logger,
    observabilidade,
  );
  const barramento = new BarramentoObservavel(infra.criarBarramento(app.log), observabilidade, app.log);
  const fabricas = RegistroFabricas.padrao({ logger: app.log });
  const operacoes = new OperacoesDeProjetos({
    cadastro: infra.criarCadastro(fabricas),
    fabricas,
    eventos: new PublicadorDeEventosIntegrados(barramento, FILAS.EVENTOS_PROJETOS),
  });
  const servidor = new ServidorRpc(barramento, FILAS.CONSULTA_PROJETOS, operacoes.operacoes(), app.log);
  const { contagem } = infra;
  const metricas = contagem ? new MetricasDeProjetos(contagem, observabilidade.metricas) : undefined;
  const intervaloMs = infra.metricasIntervaloMs ?? METRICAS_INTERVALO_PADRAO_S * 1000;
  const atualizador = metricas ? new AtualizadorPeriodico('projetos', () => metricas.atualizar(), intervaloMs, app.log) : undefined;
  const governanca = new ConsumidorDeGovernanca(
    barramento,
    CANAIS_DE_GOVERNANCA.projetos,
    montarConfiguracaoDinamica(valoresBase(infra.ajustes ?? AJUSTES_PADRAO, false), observabilidade, app.log),
  );
  return new CicloDeVidaDoServico({
    nome: 'projetos',
    app,
    banco: infra.banco,
    barramento,
    aoIniciar: async () => {
      await servidor.iniciar();
      await governanca.iniciar();
      await atualizador?.iniciar();
    },
    aoEncerrar: async () => {
      atualizador?.parar();
      await observabilidade.rastreador.encerrar();
    },
    ...(infra.retentativas ? { retentativas: infra.retentativas } : {}),
  });
}

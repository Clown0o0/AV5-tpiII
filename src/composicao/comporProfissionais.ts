import type { BarramentoCompleto } from '../domain/ports/BarramentoDeDifusao';
import type { FastifyServerOptions } from 'fastify';
import type { OpcoesDeRetentativa } from '../compartilhado/comRetentativas';
import type { ContagemDeProfissionais } from '../domain/ports/ContagemDeProfissionais';
import type { ProfissionalRepository } from '../domain/ports/ProfissionalRepository';
import { BarramentoObservavel } from '../mensageria/BarramentoObservavel';
import { AtualizadorPeriodico } from '../observabilidade/AtualizadorPeriodico';
import type { Observabilidade } from '../observabilidade/Observabilidade';
import { MetricasDeProfissionais } from '../profissionais/MetricasDeProfissionais';
import { CANAIS_DE_GOVERNANCA, FILAS } from '../mensageria/filas';
import type { LoggerDeServico } from '../mensageria/LoggerDeServico';
import { ServidorRpc } from '../mensageria/ServidorRpc';
import { OperacoesDeProfissionais } from '../profissionais/OperacoesDeProfissionais';
import type { RecursoDeBanco } from '../repositories/BancoPrisma';
import { construirAppDeSaude } from '../saude/construirAppDeSaude';
import { VerificadorDeSaude } from '../saude/VerificadorDeSaude';
import { ConsumidorDeGovernanca } from '../configuracao-dinamica/ConsumidorDeGovernanca';
import { CicloDeVidaDoServico } from './CicloDeVidaDoServico';
import { AJUSTES_PADRAO, montarConfiguracaoDinamica, valoresBase, type AjustesIniciais } from './configuracaoDinamica';
import { METRICAS_INTERVALO_PADRAO_S, type ProvedorProfissionais } from './configuracao';
import { observabilidadeSemExportacao } from './observabilidade';
import { criarAdaptadorProfissional } from './provedores';

export interface InfraestruturaDeProfissionais {
  banco: RecursoDeBanco;
  cadastro: ProfissionalRepository;
  provedor: ProvedorProfissionais;
  criarBarramento: (logger: LoggerDeServico) => BarramentoCompleto;
  logger?: FastifyServerOptions['logger'];
  retentativas?: Partial<OpcoesDeRetentativa>;
  observabilidade?: Observabilidade;
  ajustes?: AjustesIniciais;
  contagem?: ContagemDeProfissionais;
  metricasIntervaloMs?: number;
}

export function comporProfissionais(infra: InfraestruturaDeProfissionais): CicloDeVidaDoServico {
  const observabilidade = infra.observabilidade ?? observabilidadeSemExportacao('profissionais');
  const app = construirAppDeSaude(
    new VerificadorDeSaude({ banco: () => infra.banco.verificar(), mensageria: () => barramento.verificar() }),
    infra.logger,
    observabilidade,
  );
  const barramento = new BarramentoObservavel(infra.criarBarramento(app.log), observabilidade, app.log);
  const operacoes = new OperacoesDeProfissionais(criarAdaptadorProfissional(infra.provedor, infra.cadastro));
  const servidor = new ServidorRpc(barramento, FILAS.CONSULTA_PROFISSIONAIS, operacoes.operacoes(), app.log);
  const { contagem } = infra;
  const metricas = contagem ? new MetricasDeProfissionais(contagem, observabilidade.metricas) : undefined;
  const intervaloMs = infra.metricasIntervaloMs ?? METRICAS_INTERVALO_PADRAO_S * 1000;
  const atualizador = metricas ? new AtualizadorPeriodico('profissionais', () => metricas.atualizar(), intervaloMs, app.log) : undefined;
  const governanca = new ConsumidorDeGovernanca(
    barramento,
    CANAIS_DE_GOVERNANCA.profissionais,
    montarConfiguracaoDinamica(valoresBase(infra.ajustes ?? AJUSTES_PADRAO, false), observabilidade, app.log),
  );
  return new CicloDeVidaDoServico({
    nome: 'profissionais',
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

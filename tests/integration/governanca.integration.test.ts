import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { comporApi } from '../../src/composicao/comporApi';
import { comporGovernanca } from '../../src/composicao/comporGovernanca';
import type { CicloDeVidaDoServico } from '../../src/composicao/CicloDeVidaDoServico';
import { lerConfiguracao } from '../../src/composicao/configuracao';
import { lerConfiguracaoDaGovernanca } from '../../src/composicao/configuracaoDaGovernanca';
import { CONSULTA_DE_LATENCIA } from '../../src/governanca/regras/RegraDeLatencia';
import { CANAIS_DE_GOVERNANCA } from '../../src/mensageria/filas';
import { DATA_ENTREGA, DATA_REFERENCIA } from '../support/fixtures';
import { ControladorFalso, FonteDeMetricasFalsa } from '../support/governancaFalsa';
import { observabilidadeDeTeste, valorDaMetrica } from '../support/observabilidadeDeTeste';
import { InMemoryProjetoRepository } from '../support/InMemoryRepositories';
import { BancoEmMemoria, montarMalha, SEM_ESPERA, type Malha } from '../support/servicosEmMemoria';

const corpoProjeto = {
  titulo: 'Sertão em Chamas',
  produtorId: 'produtor-7',
  produtorEmail: 'produtora@filmes.dev',
  genero: 'Drama',
  duracaoEstimadaMin: 95,
  orcamentoTotal: 180000,
  dataEntrega: DATA_ENTREGA.toISOString(),
  tipoCaptacao: 'FICCAO',
  localizacao: 'São Paulo',
  estrategia: 'COSSENO',
  papeis: [{ papel: 'DIRETOR', peso: 3 }],
};

describe('Governança aplicando o estado desejado em todas as réplicas (barramento em memória)', () => {
  let malha: Malha;
  let governanca: CicloDeVidaDoServico;
  let replicaDaApi: CicloDeVidaDoServico;
  let fonte: FonteDeMetricasFalsa;

  beforeEach(async () => {
    malha = montarMalha();
    fonte = new FonteDeMetricasFalsa();
    fonte.definir(CONSULTA_DE_LATENCIA, 3);
    governanca = comporGovernanca({
      configuracao: lerConfiguracaoDaGovernanca({ GOVERNANCA_LATENCIA_JANELA_S: '0', GOVERNANCA_INTERVALO_S: '1' }),
      fonte,
      controlador: new ControladorFalso(),
      criarBarramento: () => malha.barramento,
      observabilidade: observabilidadeDeTeste('governanca', new InMemorySpanExporter()),
      retentativas: SEM_ESPERA,
    });
    replicaDaApi = comporApi({
      configuracao: lerConfiguracao({ DATABASE_URL: 'postgresql://t:t@recomendacoes-db:5432/r', CATALOGO_TTL_MS: '0', PROFISSIONAIS_TIMEOUT_MS: '500' }),
      mensageria: { rabbitmqUrl: 'amqp://guest:guest@cinebridge-mq:5672', mensagensTimeoutMs: 200 },
      banco: new BancoEmMemoria(),
      recomendacoes: new InMemoryProjetoRepository(),
      criarBarramento: () => malha.barramento,
      logger: false,
      relogio: () => DATA_REFERENCIA,
      retentativas: SEM_ESPERA,
    });
    await malha.iniciar();
  });

  afterEach(async () => {
    await governanca.encerrar();
    await replicaDaApi.encerrar();
    await malha.encerrar();
  });

  it('força a estratégia mais rápida na api e numa réplica que sobe depois; registra auditoria e expõe /health e /metrics', async () => {
    await governanca.iniciar();
    await malha.sincronizar();
    const metricasDaApi = (await malha.api.app.inject({ method: 'GET', url: '/metrics' })).body;
    expect(valorDaMetrica(metricasDaApi, 'cinebridge_config_estrategia_forcada', { estrategia: 'ORCAMENTO_REDUZIDO' })).toBe(1);
    expect(valorDaMetrica(metricasDaApi, 'cinebridge_config_alteracoes_total', { tipo: 'estrategiaForcada' })).toBe(1);
    const resposta = await malha.api.app.inject({ method: 'POST', url: '/projetos/recomendar', payload: corpoProjeto });
    expect(resposta.json<{ recomendacao: { estrategia: string } }>().recomendacao.estrategia).toBe('ORCAMENTO_REDUZIDO');

    await replicaDaApi.iniciar();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await malha.sincronizar();
    const metricasDaReplica = (await replicaDaApi.app.inject({ method: 'GET', url: '/metrics' })).body;
    expect(valorDaMetrica(metricasDaReplica, 'cinebridge_config_estrategia_forcada', { estrategia: 'ORCAMENTO_REDUZIDO' })).toBe(1);

    const metricasDaGovernanca = (await governanca.app.inject({ method: 'GET', url: '/metrics' })).body;
    expect(valorDaMetrica(metricasDaGovernanca, 'cinebridge_governanca_acoes_total', { regra: 'latencia-recomendador', decisao: 'forcar-estrategia' })).toBe(1);
    expect(valorDaMetrica(metricasDaGovernanca, 'cinebridge_governanca_valor_observado', { regra: 'latencia-recomendador', alvo: 'api' })).toBe(3);
    const saude = await governanca.app.inject({ method: 'GET', url: '/health' });
    expect(saude.json()).toEqual({ status: 'ok', mensageria: 'ok', prometheus: 'ok' });
    fonte.disponivel = false;
    const semPrometheus = await governanca.app.inject({ method: 'GET', url: '/health' });
    expect(semPrometheus.statusCode).toBe(503);
    expect(semPrometheus.json()).toEqual({ status: 'indisponivel', mensageria: 'ok', prometheus: 'falha' });
  });

  it('mensagem de governança inválida é descartada sem derrubar o serviço', async () => {
    await malha.barramento.publicarDifusao(CANAIS_DE_GOVERNANCA.api, { tipo: 'estado-desejado', estado: { amostragem: 7 } });
    await malha.sincronizar();
    expect(malha.barramento.rejeitadas).toEqual([{ tipo: 'estado-desejado', estado: { amostragem: 7 } }]);
    expect((await malha.api.app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    const metricas = (await malha.api.app.inject({ method: 'GET', url: '/metrics' })).body;
    expect(valorDaMetrica(metricas, 'cinebridge_config_amostragem_tracos')).toBe(1);
  });
});

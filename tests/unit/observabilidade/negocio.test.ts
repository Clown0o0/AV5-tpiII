import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { Registry } from 'prom-client';
import { criarInstrumentosDaApi } from '../../../src/composicao/instrumentosDaApi';
import { Convite } from '../../../src/domain/entities/Convite';
import { MembroRecomendado, Recomendacao } from '../../../src/domain/entities/Recomendacao';
import { MetricasDeNegocioObservador } from '../../../src/events/observadores/MetricasDeNegocioObservador';
import { RecomendacaoEventEmitter } from '../../../src/events/RecomendacaoEventEmitter';
import type { EventoIntegrado } from '../../../src/mensageria/codecs/eventoIntegradoJson';
import { ObservadorMedido } from '../../../src/notificacoes/ObservadorMedido';
import { MetricasPrometheus } from '../../../src/observabilidade/adaptadores/MetricasPrometheus';
import { construirAppDeSaude } from '../../../src/saude/construirAppDeSaude';
import { VerificadorDeSaude } from '../../../src/saude/VerificadorDeSaude';
import { PublicadorDeEventosDeRecomendacao } from '../../../src/services/PublicadorDeEventosDeRecomendacao';
import { CompatibilidadeEquipeVisitor } from '../../../src/visitors/CompatibilidadeEquipeVisitor';
import { criarProfissional, criarProjeto } from '../../support/fixtures';
import { observabilidadeDeTeste, valorDaMetrica } from '../../support/observabilidadeDeTeste';

describe('Métricas de negócio da api', () => {
  it('conta recomendações, convites aceitos/recusados, tempo de formação da equipe e receita potencial', async () => {
    const metricas = new MetricasPrometheus({ registro: new Registry(), servico: 'api', coletarPadrao: false });
    const instrumentos = criarInstrumentosDaApi(metricas);
    const emissor = new RecomendacaoEventEmitter().registrar(new MetricasDeNegocioObservador(instrumentos.negocio, 0.05, () => new CompatibilidadeEquipeVisitor()));
    const projeto = criarProjeto({ orcamentoTotal: 200000, criadoEm: new Date('2026-01-10T00:00:00.000Z') });
    const membro = new MembroRecomendado({ papel: 'DIRETOR', profissionalId: 'p1', score: 1, custo: 1000, rodada: 1 });
    const recomendacao = new Recomendacao({ projetoId: projeto.id, estrategia: 'ORCAMENTO_REDUZIDO', membros: [membro] });
    const convite = new Convite({ recomendacaoId: recomendacao.id, projetoId: projeto.id, profissionalId: 'p1', papel: 'DIRETOR' });
    const eventos = new PublicadorDeEventosDeRecomendacao(emissor, () => new Date('2026-01-10T01:00:00.000Z'));
    eventos.recomendacaoGerada(projeto, recomendacao, 'INICIAL', 'REPOSITORIO', [criarProfissional({ id: 'p1' })]);
    eventos.conviteRespondido(projeto, convite, true, null);
    eventos.conviteRespondido(projeto, convite, false, null);
    eventos.equipeFinalizada(projeto, recomendacao);
    await emissor.aguardarPendentes();

    const corpo = await metricas.exportar();
    expect(valorDaMetrica(corpo, 'cinebridge_recomendacoes_geradas_total', { estrategia: 'ORCAMENTO_REDUZIDO', motivo: 'INICIAL' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_equipe_compatibilidade_count', { estrategia: 'ORCAMENTO_REDUZIDO' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_convites_respondidos_total', { resposta: 'aceito' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_convites_respondidos_total', { resposta: 'recusado' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_formacao_equipe_segundos_sum')).toBe(3600);
    expect(valorDaMetrica(corpo, 'cinebridge_receita_potencial_reais_total')).toBe(10000);
  });

  it('ObservadorMedido conta entregas ok e falhas por canal e repassa a falha', async () => {
    const metricas = new MetricasPrometheus({ registro: new Registry(), servico: 'notificacoes', coletarPadrao: false });
    const entregas = metricas.contador({ nome: 'cinebridge_entregas_total', ajuda: 'x', rotulos: ['canal', 'resultado'] });
    let falhar = false;
    const medido = new ObservadorMedido({ nome: 'email-simulado', atualizar: () => { if (falhar) throw new Error('smtp'); } }, 'email', entregas);
    const evento: EventoIntegrado = { id: 'e1', nome: 'projeto.criado', origem: 'PROJETOS', projetoId: 'p', titulo: 'T', produtor: { id: 'u', nome: 'U', email: null }, destinatarios: [], ocorridoEm: new Date() };
    await medido.atualizar(evento);
    falhar = true;
    await expect(medido.atualizar(evento)).rejects.toThrow('smtp');
    const corpo = await metricas.exportar();
    expect(medido.nome).toBe('email-simulado');
    expect(valorDaMetrica(corpo, 'cinebridge_entregas_total', { canal: 'email', resultado: 'ok' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_entregas_total', { canal: 'email', resultado: 'falha' })).toBe(1);
  });

  it('HTTP: rota inexistente vira "nao-encontrada", correlacaoId inválido é substituído e 5xx conta como erro', async () => {
    const obs = observabilidadeDeTeste('profissionais', new InMemorySpanExporter());
    const app = construirAppDeSaude(new VerificadorDeSaude({ banco: async () => true, mensageria: async () => true }), false, obs);
    app.get('/quebra', async () => {
      throw new Error('falhou');
    });
    const inexistente = await app.inject({ method: 'GET', url: '/nada', headers: { 'x-correlation-id': 'inválido com espaço' } });
    await app.inject({ method: 'GET', url: '/quebra' });
    await app.inject({ method: 'POST', url: '/nada', payload: { a: 1 } });
    expect(inexistente.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
    const corpo = (await app.inject({ method: 'GET', url: '/metrics' })).body;
    expect(valorDaMetrica(corpo, 'cinebridge_http_erros_total', { rota: 'nao-encontrada', status: '404' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_http_erros_total', { rota: '/quebra', status: '500' })).toBe(1);
    expect(valorDaMetrica(corpo, 'cinebridge_http_payload_bytes_count', { metodo: 'POST', direcao: 'requisicao' })).toBe(1);
    await app.close();
  });
});

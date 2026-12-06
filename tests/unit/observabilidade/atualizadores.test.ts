import type { PrismaClient as ClienteProfissionais } from '../../../generated/profissionais';
import type { PrismaClient as ClienteProjetos } from '../../../generated/projetos';
import { Registry } from 'prom-client';
import { MetricasPrometheus } from '../../../src/observabilidade/adaptadores/MetricasPrometheus';
import { AtualizadorPeriodico } from '../../../src/observabilidade/AtualizadorPeriodico';
import { MetricasDeProfissionais } from '../../../src/profissionais/MetricasDeProfissionais';
import { MetricasDeProjetos } from '../../../src/projetos/MetricasDeProjetos';
import { PrismaContagemDeProfissionais } from '../../../src/repositories/PrismaContagemDeProfissionais';
import { PrismaContagemDeProjetos } from '../../../src/repositories/PrismaContagemDeProjetos';
import { valorDaMetrica } from '../../support/observabilidadeDeTeste';

function metricas(servico: string): MetricasPrometheus {
  return new MetricasPrometheus({ registro: new Registry(), servico, coletarPadrao: false });
}

describe('Métricas de domínio atualizadas do banco', () => {
  it('profissionais: total cadastrado e distribuição por especialidade', async () => {
    const prisma = {
      profissional: { count: jest.fn(async () => 3) },
      $queryRaw: jest.fn(async () => [{ especialidade: 'DIRETOR', total: 2 }, { especialidade: 'SONOPLASTA', total: 1 }]),
    };
    const alvo = metricas('profissionais');
    await new MetricasDeProfissionais(new PrismaContagemDeProfissionais(prisma as unknown as ClienteProfissionais), alvo).atualizar();
    const corpo = await alvo.exportar();
    expect(valorDaMetrica(corpo, 'cinebridge_profissionais_cadastrados')).toBe(3);
    expect(valorDaMetrica(corpo, 'cinebridge_profissionais_por_especialidade', { especialidade: 'DIRETOR' })).toBe(2);
  });

  it('projetos: ativos (não finalizados) por gênero', async () => {
    const groupBy = jest.fn(async () => [{ genero: 'drama', _count: { _all: 4 } }]);
    const alvo = metricas('projetos');
    await new MetricasDeProjetos(new PrismaContagemDeProjetos({ projeto: { groupBy } } as unknown as ClienteProjetos), alvo).atualizar();
    expect(groupBy).toHaveBeenCalledWith({ by: ['genero'], where: { finalizadoEm: null }, _count: { _all: true } });
    expect(valorDaMetrica(await alvo.exportar(), 'cinebridge_projetos_ativos', { genero: 'drama' })).toBe(4);
  });

  it('AtualizadorPeriodico executa na subida, repete no intervalo, registra falhas e para', async () => {
    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    let execucoes = 0;
    const atualizador = new AtualizadorPeriodico('teste', async () => {
      execucoes += 1;
      if (execucoes === 2) throw new Error('banco fora');
    }, 5, logger);
    await atualizador.iniciar();
    await new Promise((resolve) => setTimeout(resolve, 40));
    atualizador.parar();
    const total = execucoes;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(total).toBeGreaterThanOrEqual(2);
    expect(execucoes).toBe(total);
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ atualizador: 'teste' }), 'falha ao atualizar métricas');
  });
});

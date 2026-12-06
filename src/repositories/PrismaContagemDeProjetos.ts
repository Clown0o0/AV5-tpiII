import type { PrismaClient } from '../../generated/projetos';
import type { ContagemDeProjetos } from '../domain/ports/ContagemDeProjetos';

export class PrismaContagemDeProjetos implements ContagemDeProjetos {
  constructor(private readonly prisma: PrismaClient) {}

  async contarAtivosPorGenero(): Promise<ReadonlyMap<string, number>> {
    const grupos = await this.prisma.projeto.groupBy({ by: ['genero'], where: { finalizadoEm: null }, _count: { _all: true } });
    return new Map(grupos.map((grupo) => [grupo.genero, grupo._count._all]));
  }
}

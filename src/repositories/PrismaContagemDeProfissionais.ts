import type { PrismaClient } from '../../generated/profissionais';
import type { ContagemDeProfissionais, ContagemPorEspecialidade } from '../domain/ports/ContagemDeProfissionais';

interface LinhaPorEspecialidade {
  especialidade: string;
  total: number;
}

export class PrismaContagemDeProfissionais implements ContagemDeProfissionais {
  constructor(private readonly prisma: PrismaClient) {}

  async contar(): Promise<ContagemPorEspecialidade> {
    const [total, linhas] = await Promise.all([
      this.prisma.profissional.count(),
      this.prisma.$queryRaw<LinhaPorEspecialidade[]>`SELECT unnest("especialidades")::text AS especialidade, COUNT(*)::int AS total FROM "Profissional" GROUP BY 1`,
    ]);
    return { total, porEspecialidade: new Map(linhas.map((linha) => [linha.especialidade, Number(linha.total)])) };
  }
}

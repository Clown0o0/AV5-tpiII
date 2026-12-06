import { PrismaClient } from '../../generated/profissionais';
import { comporProfissionais } from '../composicao/comporProfissionais';
import { lerConfiguracaoDeObservabilidade, lerConfiguracaoDeServico, lerOuEncerrar } from '../composicao/configuracao';
import { criarObservabilidade } from '../composicao/observabilidade';
import { BarramentoAmqp } from '../mensageria/BarramentoAmqp';
import { BancoPrisma } from '../repositories/BancoPrisma';
import { PrismaContagemDeProfissionais } from '../repositories/PrismaContagemDeProfissionais';
import { PrismaProfissionalRepository } from '../repositories/PrismaProfissionalRepository';
import { carregarArquivoEnv, executarServico } from './executarServico';

carregarArquivoEnv();

const configuracao = lerOuEncerrar(() => lerConfiguracaoDeServico(process.env, 3001));
const observacao = lerOuEncerrar(() => lerConfiguracaoDeObservabilidade(process.env));
const prisma = new PrismaClient();

executarServico(
  comporProfissionais({
    banco: new BancoPrisma(prisma),
    cadastro: new PrismaProfissionalRepository(prisma),
    provedor: configuracao.provedorProfissionais,
    criarBarramento: (logger) => new BarramentoAmqp({ url: configuracao.rabbitmqUrl, logger }),
    ajustes: { nivelLog: configuracao.nivelLog, amostragem: observacao.amostragem },
    observabilidade: criarObservabilidade({ servico: 'profissionais', nivelLog: configuracao.nivelLog, configuracao: observacao }),
    contagem: new PrismaContagemDeProfissionais(prisma),
    metricasIntervaloMs: observacao.metricasIntervaloMs,
  }),
  configuracao,
);

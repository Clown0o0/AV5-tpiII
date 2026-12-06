import { PrismaClient } from '../../generated/projetos';
import { comporProjetos } from '../composicao/comporProjetos';
import { lerConfiguracaoDeObservabilidade, lerConfiguracaoDeServico, lerOuEncerrar } from '../composicao/configuracao';
import { criarObservabilidade } from '../composicao/observabilidade';
import { BarramentoAmqp } from '../mensageria/BarramentoAmqp';
import { BancoPrisma } from '../repositories/BancoPrisma';
import { PrismaContagemDeProjetos } from '../repositories/PrismaContagemDeProjetos';
import { PrismaProjetoRepository } from '../repositories/PrismaProjetoRepository';
import { carregarArquivoEnv, executarServico } from './executarServico';

carregarArquivoEnv();

const configuracao = lerOuEncerrar(() => lerConfiguracaoDeServico(process.env, 3002));
const observacao = lerOuEncerrar(() => lerConfiguracaoDeObservabilidade(process.env));
const prisma = new PrismaClient();

executarServico(
  comporProjetos({
    banco: new BancoPrisma(prisma),
    criarCadastro: (fabricas) => new PrismaProjetoRepository(prisma, fabricas),
    criarBarramento: (logger) => new BarramentoAmqp({ url: configuracao.rabbitmqUrl, logger }),
    ajustes: { nivelLog: configuracao.nivelLog, amostragem: observacao.amostragem },
    observabilidade: criarObservabilidade({ servico: 'projetos', nivelLog: configuracao.nivelLog, configuracao: observacao }),
    contagem: new PrismaContagemDeProjetos(prisma),
    metricasIntervaloMs: observacao.metricasIntervaloMs,
  }),
  configuracao,
);

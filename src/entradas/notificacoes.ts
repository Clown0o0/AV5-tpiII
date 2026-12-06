import { PrismaClient } from '../../generated/notificacoes';
import { comporNotificacoes } from '../composicao/comporNotificacoes';
import { lerConfiguracaoDeObservabilidade, lerConfiguracaoDeServico, lerOuEncerrar } from '../composicao/configuracao';
import { criarObservabilidade } from '../composicao/observabilidade';
import { BarramentoAmqp } from '../mensageria/BarramentoAmqp';
import { BancoPrisma } from '../repositories/BancoPrisma';
import { PrismaNotificacaoRepository } from '../repositories/PrismaNotificacaoRepository';
import { carregarArquivoEnv, executarServico } from './executarServico';

carregarArquivoEnv();

const configuracao = lerOuEncerrar(() => lerConfiguracaoDeServico(process.env, 3003));
const observacao = lerOuEncerrar(() => lerConfiguracaoDeObservabilidade(process.env));
const prisma = new PrismaClient();

executarServico(
  comporNotificacoes({
    banco: new BancoPrisma(prisma),
    notificacoes: new PrismaNotificacaoRepository(prisma),
    criarBarramento: (logger) => new BarramentoAmqp({ url: configuracao.rabbitmqUrl, logger }),
    ajustes: { nivelLog: configuracao.nivelLog, amostragem: observacao.amostragem },
    observabilidade: criarObservabilidade({ servico: 'notificacoes', nivelLog: configuracao.nivelLog, configuracao: observacao }),
  }),
  configuracao,
);

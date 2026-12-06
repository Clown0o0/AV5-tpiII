// submarino
import { PrismaClient } from '../generated/api';
import { comporApi } from './composicao/comporApi';
import { lerConfiguracao, lerConfiguracaoDeMensageria, lerConfiguracaoDeObservabilidade, lerOuEncerrar } from './composicao/configuracao';
import { criarObservabilidade } from './composicao/observabilidade';
import { carregarArquivoEnv, executarServico } from './entradas/executarServico';
import { BarramentoAmqp } from './mensageria/BarramentoAmqp';
import { BancoPrisma } from './repositories/BancoPrisma';
import { PrismaRecomendacaoRepository } from './repositories/PrismaRecomendacaoRepository';

const CANAIS_DE_CONSULTA_DA_API = 8;

carregarArquivoEnv();

const configuracao = lerOuEncerrar(() => lerConfiguracao(process.env));
const mensageria = lerOuEncerrar(() => lerConfiguracaoDeMensageria(process.env));
const observacao = lerOuEncerrar(() => lerConfiguracaoDeObservabilidade(process.env));
const prisma = new PrismaClient();

executarServico(
  comporApi({
    configuracao,
    mensageria,
    banco: new BancoPrisma(prisma),
    recomendacoes: new PrismaRecomendacaoRepository(prisma),
    criarBarramento: (logger) => new BarramentoAmqp({ url: mensageria.rabbitmqUrl, logger, canaisDeConsulta: CANAIS_DE_CONSULTA_DA_API }),
    observabilidade: criarObservabilidade({ servico: 'api', nivelLog: configuracao.nivelLog, configuracao: observacao }),
    comissaoPlataforma: observacao.comissaoPlataforma,
    amostragem: observacao.amostragem,
  }),
  configuracao,
);

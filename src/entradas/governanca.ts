import { comporGovernanca } from '../composicao/comporGovernanca';
import { lerConfiguracaoDaGovernanca } from '../composicao/configuracaoDaGovernanca';
import { lerConfiguracaoDeObservabilidade, lerOuEncerrar } from '../composicao/configuracao';
import { criarObservabilidade } from '../composicao/observabilidade';
import { ControladorDeContainersDocker } from '../governanca/adaptadores/ControladorDeContainersDocker';
import { FonteDeMetricasPrometheus } from '../governanca/adaptadores/FonteDeMetricasPrometheus';
import { BarramentoAmqp } from '../mensageria/BarramentoAmqp';
import { carregarArquivoEnv, executarServico } from './executarServico';

carregarArquivoEnv();

const configuracao = lerOuEncerrar(() => lerConfiguracaoDaGovernanca(process.env));
const observacao = lerOuEncerrar(() => lerConfiguracaoDeObservabilidade(process.env));

executarServico(
  comporGovernanca({
    configuracao,
    fonte: new FonteDeMetricasPrometheus(configuracao.prometheusUrl),
    controlador: new ControladorDeContainersDocker({ socketPath: configuracao.dockerSocket }),
    criarBarramento: (logger) => new BarramentoAmqp({ url: configuracao.rabbitmqUrl, logger }),
    observabilidade: criarObservabilidade({ servico: 'governanca', nivelLog: configuracao.nivelLog, configuracao: observacao }),
  }),
  configuracao,
);

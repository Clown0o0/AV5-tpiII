import { request } from 'node:http';
import { lista, objeto, type ObjetoJson } from '../../mensageria/leitorJson';
import {
  ROTULO_BASE,
  ROTULO_ESCALAVEL,
  ROTULO_REPLICA,
  ROTULO_SERVICO,
  type ContainerGerenciado,
  type ControladorDeContainers,
  type UsoDeVolume,
} from '../ControladorDeContainers';

export type DestinoDoDocker = { readonly socketPath: string } | { readonly host: string; readonly port: number };

interface RespostaDoDocker {
  readonly status: number;
  readonly dados: unknown;
}

const PRAZO_PADRAO_MS = 15000;
const VERDADEIRO = 'true';
const ROTULO_SERVICO_DO_COMPOSE = 'com.docker.compose.service';
const ROTULO_PROJETO_DO_COMPOSE = 'com.docker.compose.project';
const PREFIXO_CINEBRIDGE = 'cinebridge.';

export class ControladorDeContainersDocker implements ControladorDeContainers {
  constructor(
    private readonly destino: DestinoDoDocker,
    private readonly prazoMs = PRAZO_PADRAO_MS,
  ) {}

  async listarEscalaveis(): Promise<readonly ContainerGerenciado[]> {
    const filtro = encodeURIComponent(JSON.stringify({ label: [`${ROTULO_ESCALAVEL}=${VERDADEIRO}`] }));
    const containers = lista(await this.exigir('GET', `/containers/json?filters=${filtro}`), 'containers');
    return containers.flatMap((item) => {
      const container = objeto(item, 'container');
      const rotulos = rotulosDe(container.Labels);
      if (rotulos[ROTULO_ESCALAVEL] !== VERDADEIRO) return [];
      const nome = (lista(container.Names, 'Names')[0] ?? '').toString().replace(/^\//, '');
      return [{ id: String(container.Id), nome, servico: rotulos[ROTULO_SERVICO] ?? nome, replica: rotulos[ROTULO_REPLICA] === VERDADEIRO }];
    });
  }

  async criarReplica(base: ContainerGerenciado, nome: string): Promise<ContainerGerenciado> {
    if (base.replica) throw new Error('Réplicas são criadas somente a partir do container base');
    const inspecao = objeto(await this.exigir('GET', `/containers/${encodeURIComponent(base.id)}/json`), 'inspeção');
    const config = objeto(inspecao.Config, 'Config');
    const hostConfig = objeto(inspecao.HostConfig, 'HostConfig');
    const rotulos = rotulosDe(config.Labels);
    if (rotulos[ROTULO_ESCALAVEL] !== VERDADEIRO) throw new Error(`O container ${base.nome} não tem o rótulo ${ROTULO_ESCALAVEL}=true`);
    const rede = Object.keys(objeto(objeto(inspecao.NetworkSettings, 'NetworkSettings').Networks, 'Networks'))[0];
    if (rede === undefined) throw new Error(`O container ${base.nome} não está em nenhuma rede`);
    const corpo = {
      Image: config.Image,
      Env: config.Env,
      Cmd: config.Cmd,
      Entrypoint: config.Entrypoint,
      WorkingDir: config.WorkingDir,
      User: config.User,
      Healthcheck: config.Healthcheck,
      Labels: { ...rotulosDaReplica(rotulos), [ROTULO_REPLICA]: VERDADEIRO, [ROTULO_BASE]: base.nome },
      HostConfig: { NetworkMode: rede, RestartPolicy: { Name: 'unless-stopped' }, LogConfig: hostConfig.LogConfig },
      NetworkingConfig: { EndpointsConfig: { [rede]: { Aliases: [rotulos[ROTULO_SERVICO_DO_COMPOSE] ?? base.servico] } } },
    };
    const criado = objeto(await this.exigir('POST', `/containers/create?name=${encodeURIComponent(nome)}`, corpo), 'criação');
    const id = String(criado.Id);
    await this.exigir('POST', `/containers/${encodeURIComponent(id)}/start`);
    return { id, nome, servico: base.servico, replica: true };
  }

  async remover(replica: ContainerGerenciado): Promise<void> {
    const inspecao = objeto(await this.exigir('GET', `/containers/${encodeURIComponent(replica.id)}/json`), 'inspeção');
    const rotulos = rotulosDe(objeto(inspecao.Config, 'Config').Labels);
    if (rotulos[ROTULO_ESCALAVEL] !== VERDADEIRO || rotulos[ROTULO_REPLICA] !== VERDADEIRO) {
      throw new Error(`Recusado: ${replica.nome} não é uma réplica escalável criada pela governança`);
    }
    await this.exigir('DELETE', `/containers/${encodeURIComponent(replica.id)}?force=true`);
  }

  async usoDosVolumes(): Promise<readonly UsoDeVolume[]> {
    const df = objeto(await this.exigir('GET', '/system/df?type=volume'), 'system/df');
    const volumes = df.Volumes === null || df.Volumes === undefined ? [] : lista(df.Volumes, 'Volumes');
    return volumes.map((item) => {
      const volume = objeto(item, 'volume');
      const uso = volume.UsageData === null || volume.UsageData === undefined ? {} : objeto(volume.UsageData, 'UsageData');
      return { nome: String(volume.Name), bytes: typeof uso.Size === 'number' ? uso.Size : 0 };
    });
  }

  private async exigir(metodo: string, caminho: string, corpo?: unknown): Promise<unknown> {
    const resposta = await this.requisitar(metodo, caminho, corpo);
    if (resposta.status >= 400) throw new Error(`Docker ${metodo} ${caminho.split('?')[0]} respondeu HTTP ${resposta.status}: ${mensagemDe(resposta.dados)}`);
    return resposta.dados;
  }

  private requisitar(metodo: string, caminho: string, corpo?: unknown): Promise<RespostaDoDocker> {
    const texto = corpo === undefined ? undefined : JSON.stringify(corpo);
    const cabecalhos = texto === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(texto) };
    return new Promise((resolve, rejeitar) => {
      const pedido = request({ ...this.destino, path: caminho, method: metodo, headers: cabecalhos, timeout: this.prazoMs }, (resposta) => {
        const partes: Buffer[] = [];
        resposta.on('data', (parte: Buffer) => partes.push(parte));
        resposta.on('error', rejeitar);
        resposta.on('end', () => {
          const bruto = Buffer.concat(partes).toString('utf8');
          resolve({ status: resposta.statusCode ?? 0, dados: lerJson(bruto) });
        });
      });
      pedido.on('timeout', () => pedido.destroy(new Error('Docker não respondeu a tempo')));
      pedido.on('error', rejeitar);
      pedido.end(texto);
    });
  }
}

function rotulosDe(valor: unknown): Readonly<Record<string, string>> {
  if (valor === null || valor === undefined) return {};
  const rotulos: ObjetoJson = objeto(valor, 'Labels');
  return Object.fromEntries(Object.entries(rotulos).filter((par): par is [string, string] => typeof par[1] === 'string'));
}

function rotulosDaReplica(rotulos: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(rotulos).filter(([chave]) => chave.startsWith(PREFIXO_CINEBRIDGE) || chave === ROTULO_PROJETO_DO_COMPOSE));
}

function mensagemDe(dados: unknown): string {
  return typeof dados === 'object' && dados !== null && 'message' in dados ? String(dados.message) : '';
}

function lerJson(bruto: string): unknown {
  if (bruto.trim() === '') return null;
  try {
    return JSON.parse(bruto);
  } catch {
    return bruto;
  }
}

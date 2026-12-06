import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ControladorDeContainersDocker } from '../../../src/governanca/adaptadores/ControladorDeContainersDocker';
import { FonteDeMetricasPrometheus, type RespostaHttp } from '../../../src/governanca/adaptadores/FonteDeMetricasPrometheus';

function resposta(corpo: unknown, status = 200): RespostaHttp {
  return { ok: status < 400, status, json: async () => corpo };
}

describe('FonteDeMetricasPrometheus (fetch falso)', () => {
  it('consulta /api/v1/query e converte vetor e escalar', async () => {
    const urls: string[] = [];
    const fonte = new FonteDeMetricasPrometheus('http://prometheus:9090/', async (url) => {
      urls.push(url);
      if (url.includes('scalar')) return resposta({ status: 'success', data: { resultType: 'scalar', result: [1, '0.5'] } });
      return resposta({ status: 'success', data: { resultType: 'vector', result: [{ metric: { servico: 'api', n: 1 }, value: [1, '0.9'] }, { metric: {}, value: [1, 2] }] } });
    });
    expect(await fonte.consultar('rate(x[1m])')).toEqual([{ rotulos: { servico: 'api' }, valor: 0.9 }, { rotulos: {}, valor: Number.NaN }]);
    expect(await fonte.consultar('scalar(1)')).toEqual([{ rotulos: {}, valor: 0.5 }]);
    expect(urls[0]).toBe('http://prometheus:9090/api/v1/query?query=rate(x%5B1m%5D)');
  });

  it('falhas viram erro na consulta e false na verificação', async () => {
    const erroHttp = new FonteDeMetricasPrometheus('http://p', async () => resposta({}, 503));
    await expect(erroHttp.consultar('up')).rejects.toThrow('HTTP 503');
    expect(await erroHttp.verificar()).toBe(false);
    await expect(new FonteDeMetricasPrometheus('http://p', async () => resposta({ status: 'error' })).consultar('up')).rejects.toThrow('não executou');
    await expect(new FonteDeMetricasPrometheus('http://p', async () => resposta({ status: 'success', data: { resultType: 'matrix', result: [] } })).consultar('up')).rejects.toThrow('não suportado');
    expect(await new FonteDeMetricasPrometheus('http://p', async () => Promise.reject(new Error('rede'))).verificar()).toBe(false);
    expect(await new FonteDeMetricasPrometheus('http://p', async () => resposta('Prometheus is Ready.')).verificar()).toBe(true);
  });
});

interface Pedido {
  metodo: string;
  url: string;
  corpo: unknown;
}

describe('ControladorDeContainersDocker (servidor node:http falso)', () => {
  let servidor: Server;
  let pedidos: Pedido[];
  let rotulosDoAlvo: Record<string, string>;
  let controlador: ControladorDeContainersDocker;

  const inspecao = (rotulos: Record<string, string>) => ({
    Config: { Image: 'cinebridge-api', Env: ['PORT=3000'], Cmd: ['node'], Labels: rotulos, Healthcheck: { Test: ['CMD', 'curl'] } },
    HostConfig: { PortBindings: { '3000/tcp': [{ HostPort: '3000' }] }, LogConfig: { Type: 'json-file' } },
    NetworkSettings: { Networks: { 'cinebridge_cinebridge-net': {} } },
  });

  function responder(requisicao: IncomingMessage, saida: ServerResponse, corpo: unknown): void {
    const url = requisicao.url ?? '';
    pedidos.push({ metodo: requisicao.method ?? '', url, corpo });
    const enviar = (status: number, dados?: unknown): void => {
      saida.writeHead(status, { 'content-type': 'application/json' });
      saida.end(dados === undefined ? '' : JSON.stringify(dados));
    };
    if (url.startsWith('/containers/json')) {
      return enviar(200, [
        { Id: 'a1', Names: ['/cinebridge-api'], Labels: { 'cinebridge.escalavel': 'true', 'cinebridge.servico': 'api' } },
        { Id: 'a2', Names: ['/cinebridge-api-r1'], Labels: { 'cinebridge.escalavel': 'true', 'cinebridge.servico': 'api', 'cinebridge.replica': 'true' } },
        { Id: 'db', Names: ['/profissionais-db'], Labels: null },
      ]);
    }
    if (url === '/containers/a1/json') return enviar(200, inspecao({ 'cinebridge.escalavel': 'true', 'cinebridge.servico': 'api', 'com.docker.compose.service': 'cinebridge-api', 'com.docker.compose.project': 'cinebridge', 'com.docker.compose.container-number': '1' }));
    if (url === '/containers/alvo/json') return enviar(200, inspecao(rotulosDoAlvo));
    if (url === '/containers/semrede/json') return enviar(200, { ...inspecao({ 'cinebridge.escalavel': 'true' }), NetworkSettings: { Networks: {} } });
    if (url.startsWith('/containers/create')) return enviar(201, { Id: 'novo' });
    if (url === '/containers/novo/start') return enviar(204);
    if (url.startsWith('/containers/alvo?force=true')) return enviar(204);
    if (url.startsWith('/system/df')) return enviar(200, { Volumes: [{ Name: 'cinebridge_loki-dados', UsageData: { Size: 2048 } }, { Name: 'x', UsageData: null }] });
    return enviar(404, { message: 'no such container' });
  }

  beforeAll(async () => {
    servidor = createServer((requisicao, saida) => {
      const partes: Buffer[] = [];
      requisicao.on('data', (parte: Buffer) => partes.push(parte));
      requisicao.on('end', () => {
        const texto = Buffer.concat(partes).toString('utf8');
        responder(requisicao, saida, texto ? JSON.parse(texto) : undefined);
      });
    });
    await new Promise<void>((resolve) => servidor.listen(0, '127.0.0.1', resolve));
    const { port } = servidor.address() as AddressInfo;
    controlador = new ControladorDeContainersDocker({ host: '127.0.0.1', port });
  });

  beforeEach(() => {
    pedidos = [];
    rotulosDoAlvo = { 'cinebridge.escalavel': 'true', 'cinebridge.replica': 'true' };
  });

  afterAll(async () => {
    await new Promise((resolve) => servidor.close(resolve));
  });

  it('lista só containers com cinebridge.escalavel=true filtrando no Docker', async () => {
    const containers = await controlador.listarEscalaveis();
    expect(decodeURIComponent(pedidos[0]?.url ?? '')).toBe('/containers/json?filters={"label":["cinebridge.escalavel=true"]}');
    expect(containers).toEqual([
      { id: 'a1', nome: 'cinebridge-api', servico: 'api', replica: false },
      { id: 'a2', nome: 'cinebridge-api-r1', servico: 'api', replica: true },
    ]);
  });

  it('cria a réplica a partir do inspect: mesma imagem e env, rede cinebridge, alias do serviço e sem portas no host', async () => {
    const replica = await controlador.criarReplica({ id: 'a1', nome: 'cinebridge-api', servico: 'api', replica: false }, 'cinebridge-api-r2');
    expect(replica).toEqual({ id: 'novo', nome: 'cinebridge-api-r2', servico: 'api', replica: true });
    const criacao = pedidos.find((pedido) => pedido.url.startsWith('/containers/create'));
    expect(criacao?.url).toBe('/containers/create?name=cinebridge-api-r2');
    expect(criacao?.corpo).toEqual({
      Image: 'cinebridge-api',
      Env: ['PORT=3000'],
      Cmd: ['node'],
      Healthcheck: { Test: ['CMD', 'curl'] },
      Labels: {
        'cinebridge.escalavel': 'true',
        'cinebridge.servico': 'api',
        'com.docker.compose.project': 'cinebridge',
        'cinebridge.replica': 'true',
        'cinebridge.base': 'cinebridge-api',
      },
      HostConfig: { NetworkMode: 'cinebridge_cinebridge-net', RestartPolicy: { Name: 'unless-stopped' }, LogConfig: { Type: 'json-file' } },
      NetworkingConfig: { EndpointsConfig: { 'cinebridge_cinebridge-net': { Aliases: ['cinebridge-api'] } } },
    });
    expect(pedidos.at(-1)).toMatchObject({ metodo: 'POST', url: '/containers/novo/start' });
  });

  it('recusa réplica de réplica, base sem rótulo escalável ou sem rede', async () => {
    await expect(controlador.criarReplica({ id: 'a2', nome: 'r', servico: 'api', replica: true }, 'x')).rejects.toThrow('container base');
    rotulosDoAlvo = { 'cinebridge.servico': 'banco' };
    await expect(controlador.criarReplica({ id: 'alvo', nome: 'profissionais-db', servico: 'db', replica: false }, 'x')).rejects.toThrow('cinebridge.escalavel=true');
    await expect(controlador.criarReplica({ id: 'semrede', nome: 'sem', servico: 'x', replica: false }, 'x')).rejects.toThrow('nenhuma rede');
    await expect(controlador.criarReplica({ id: 'sumiu', nome: 'sumiu', servico: 'x', replica: false }, 'x')).rejects.toThrow('HTTP 404: no such container');
  });

  it('remove apenas réplicas escaláveis confirmadas pelo inspect e mede os volumes', async () => {
    await controlador.remover({ id: 'alvo', nome: 'cinebridge-api-r1', servico: 'api', replica: true });
    expect(pedidos.at(-1)).toMatchObject({ metodo: 'DELETE', url: '/containers/alvo?force=true' });
    rotulosDoAlvo = { 'cinebridge.escalavel': 'true' };
    await expect(controlador.remover({ id: 'alvo', nome: 'cinebridge-api', servico: 'api', replica: true })).rejects.toThrow('Recusado');
    expect(await controlador.usoDosVolumes()).toEqual([{ nome: 'cinebridge_loki-dados', bytes: 2048 }, { nome: 'x', bytes: 0 }]);
  });

  it('erro de conexão com o socket é propagado', async () => {
    const semDocker = new ControladorDeContainersDocker({ host: '127.0.0.1', port: 1 }, 500);
    await expect(semDocker.usoDosVolumes()).rejects.toThrow();
  });
});

import { obterOuCalcular } from '../../compartilhado/memoizacao';
import type { Medidor } from '../../observabilidade/Metricas';
import type { AuditoriaDeGovernanca } from '../AuditoriaDeGovernanca';
import type { ContainerGerenciado, ControladorDeContainers } from '../ControladorDeContainers';
import type { FonteDeMetricas } from '../FonteDeMetricas';
import { JanelaSustentada } from '../JanelaSustentada';
import type { RegraDeGovernanca } from '../RegraDeGovernanca';

export interface OpcoesRegraDeReplicas {
  readonly cpuAlta: number;
  readonly cpuBaixa: number;
  readonly janelaMs: number;
  readonly maximoDeReplicas: number;
  readonly cooldownMs: number;
}

export const CONSULTA_DE_CPU = 'avg by (servico) (rate(process_cpu_seconds_total{servico!="governanca"}[1m]))';

interface JanelasDoServico {
  readonly alta: JanelaSustentada;
  readonly baixa: JanelaSustentada;
}

export class RegraDeReplicas implements RegraDeGovernanca {
  readonly nome = 'replicas-cpu';
  private readonly janelas = new Map<string, JanelasDoServico>();
  private readonly ultimaAcao = new Map<string, number>();

  constructor(
    private readonly fonte: FonteDeMetricas,
    private readonly controlador: ControladorDeContainers,
    private readonly auditoria: AuditoriaDeGovernanca,
    private readonly replicasAtivas: Medidor,
    private readonly opcoes: OpcoesRegraDeReplicas,
  ) {}

  async avaliar(agoraMs: number): Promise<void> {
    const containers = await this.controlador.listarEscalaveis();
    const cpuPorServico = new Map((await this.fonte.consultar(CONSULTA_DE_CPU)).map((amostra) => [amostra.rotulos.servico ?? '', amostra.valor]));
    for (const base of containers.filter((container) => !container.replica)) {
      const replicas = containers.filter((container) => container.replica && container.servico === base.servico);
      this.replicasAtivas.definir(replicas.length, { servico_alvo: base.servico });
      await this.avaliarServico(agoraMs, base, replicas, cpuPorServico.get(base.servico));
    }
  }

  async removerTodas(): Promise<void> {
    const replicas = (await this.controlador.listarEscalaveis()).filter((container) => container.replica);
    for (const replica of replicas) await this.controlador.remover(replica);
    for (const servico of new Set(replicas.map((replica) => replica.servico))) this.replicasAtivas.definir(0, { servico_alvo: servico });
    if (replicas.length === 0) return;
    this.auditoria.registrar({
      regra: this.nome,
      metrica: 'encerramento da governança',
      observado: replicas.length,
      limite: 0,
      decisao: 'remover-replicas-no-encerramento',
      alvo: replicas.map((replica) => replica.nome).join(','),
      antes: replicas.length,
      depois: 0,
    });
  }

  private async avaliarServico(agoraMs: number, base: ContainerGerenciado, replicas: readonly ContainerGerenciado[], cpu: number | undefined): Promise<void> {
    const janelas = obterOuCalcular(this.janelas, base.servico, () => ({ alta: new JanelaSustentada(this.opcoes.janelaMs), baixa: new JanelaSustentada(this.opcoes.janelaMs) }));
    if (cpu === undefined || !Number.isFinite(cpu)) {
      janelas.alta.reiniciar();
      janelas.baixa.reiniciar();
      return;
    }
    this.auditoria.observar(this.nome, base.servico, cpu);
    const alta = janelas.alta.observar(cpu > this.opcoes.cpuAlta, agoraMs);
    const baixa = janelas.baixa.observar(cpu < this.opcoes.cpuBaixa, agoraMs);
    if (this.emCooldown(base.servico, agoraMs)) return;
    if (alta && replicas.length < this.opcoes.maximoDeReplicas) await this.criar(agoraMs, base, replicas, cpu);
    else if (baixa && replicas.length > 0) await this.encerrar(agoraMs, base, replicas, cpu);
  }

  private async criar(agoraMs: number, base: ContainerGerenciado, replicas: readonly ContainerGerenciado[], cpu: number): Promise<void> {
    const nome = proximoNome(base, replicas);
    await this.controlador.criarReplica(base, nome);
    this.ultimaAcao.set(base.servico, agoraMs);
    this.replicasAtivas.definir(replicas.length + 1, { servico_alvo: base.servico });
    this.auditoria.registrar({
      regra: this.nome,
      metrica: 'CPU média por container (núcleos)',
      observado: cpu,
      limite: this.opcoes.cpuAlta,
      decisao: 'criar-replica',
      alvo: nome,
      antes: replicas.length,
      depois: replicas.length + 1,
    });
  }

  private async encerrar(agoraMs: number, base: ContainerGerenciado, replicas: readonly ContainerGerenciado[], cpu: number): Promise<void> {
    for (const replica of replicas) await this.controlador.remover(replica);
    this.ultimaAcao.set(base.servico, agoraMs);
    this.replicasAtivas.definir(0, { servico_alvo: base.servico });
    this.auditoria.registrar({
      regra: this.nome,
      metrica: 'CPU média por container (núcleos)',
      observado: cpu,
      limite: this.opcoes.cpuBaixa,
      decisao: 'remover-replicas',
      alvo: base.servico,
      antes: replicas.length,
      depois: 0,
    });
  }

  private emCooldown(servico: string, agoraMs: number): boolean {
    const ultima = this.ultimaAcao.get(servico);
    return ultima !== undefined && agoraMs - ultima < this.opcoes.cooldownMs;
  }
}

function proximoNome(base: ContainerGerenciado, replicas: readonly ContainerGerenciado[]): string {
  const usados = new Set(replicas.map((replica) => replica.nome));
  let indice = 1;
  while (usados.has(`${base.nome}-r${indice}`)) indice += 1;
  return `${base.nome}-r${indice}`;
}

import type { ContainerGerenciado, ControladorDeContainers, UsoDeVolume } from '../../src/governanca/ControladorDeContainers';
import type { AmostraDeMetrica, FonteDeMetricas } from '../../src/governanca/FonteDeMetricas';

export class FonteDeMetricasFalsa implements FonteDeMetricas {
  readonly respostas = new Map<string, readonly AmostraDeMetrica[]>();
  disponivel = true;

  definir(consulta: string, ...valores: Array<number | [string, number]>): void {
    this.respostas.set(
      consulta,
      valores.map((valor): AmostraDeMetrica => (typeof valor === 'number' ? { rotulos: {}, valor } : { rotulos: { servico: valor[0] }, valor: valor[1] })),
    );
  }

  async consultar(consulta: string): Promise<readonly AmostraDeMetrica[]> {
    if (!this.disponivel) throw new Error('prometheus fora');
    return this.respostas.get(consulta) ?? [];
  }

  async verificar(): Promise<boolean> {
    return this.disponivel;
  }
}

export class ControladorFalso implements ControladorDeContainers {
  readonly containers: ContainerGerenciado[] = [];
  readonly removidos: string[] = [];
  volumes: UsoDeVolume[] = [];

  base(servico: string): ContainerGerenciado {
    const container = { id: `id-${servico}`, nome: `cinebridge-${servico}`, servico, replica: false };
    this.containers.push(container);
    return container;
  }

  async listarEscalaveis(): Promise<readonly ContainerGerenciado[]> {
    return [...this.containers];
  }

  async criarReplica(base: ContainerGerenciado, nome: string): Promise<ContainerGerenciado> {
    const replica = { id: `id-${nome}`, nome, servico: base.servico, replica: true };
    this.containers.push(replica);
    return replica;
  }

  async remover(replica: ContainerGerenciado): Promise<void> {
    if (!replica.replica) throw new Error('não é réplica');
    this.removidos.push(replica.nome);
    this.containers.splice(this.containers.indexOf(replica), 1);
  }

  async usoDosVolumes(): Promise<readonly UsoDeVolume[]> {
    return this.volumes;
  }

  replicas(servico: string): string[] {
    return this.containers.filter((container) => container.replica && container.servico === servico).map((container) => container.nome);
  }
}

export const ROTULO_ESCALAVEL = 'cinebridge.escalavel';
export const ROTULO_REPLICA = 'cinebridge.replica';
export const ROTULO_SERVICO = 'cinebridge.servico';
export const ROTULO_BASE = 'cinebridge.base';

export interface ContainerGerenciado {
  readonly id: string;
  readonly nome: string;
  readonly servico: string;
  readonly replica: boolean;
}

export interface UsoDeVolume {
  readonly nome: string;
  readonly bytes: number;
}

export interface ControladorDeContainers {
  listarEscalaveis(): Promise<readonly ContainerGerenciado[]>;
  criarReplica(base: ContainerGerenciado, nome: string): Promise<ContainerGerenciado>;
  remover(replica: ContainerGerenciado): Promise<void>;
  usoDosVolumes(): Promise<readonly UsoDeVolume[]>;
}

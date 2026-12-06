import { NIVEIS_DE_LOG, type NivelDeLog } from '../../composicao/configuracao';
import {
  CHAVES_DE_CONFIGURACAO,
  NIVEL_DE_COMPRESSAO_MAXIMO,
  type EstadoDesejado,
  type ValoresDeConfiguracao,
} from '../../configuracao-dinamica/ValoresDeConfiguracao';
import { TIPOS_ESTRATEGIA, type TipoEstrategia } from '../../domain/entities/Projeto';
import { ErroValidacao } from '../../domain/errors';

export const TIPO_DA_MENSAGEM = 'estado-desejado';
const MAIOR_TTL_MS = 86_400_000;
const MAIOR_CACHE = 1_000_000;

export interface MensagemDeEstadoDesejado {
  readonly tipo: typeof TIPO_DA_MENSAGEM;
  readonly servico: string;
  readonly emitidoEm: string;
  readonly estado: EstadoDesejado;
}

export function estadoDesejadoParaJson(servico: string, estado: EstadoDesejado, emitidoEm: Date): MensagemDeEstadoDesejado {
  return { tipo: TIPO_DA_MENSAGEM, servico, emitidoEm: emitidoEm.toISOString(), estado: { ...estado } };
}

export function estadoDesejadoDeJson(valor: unknown): EstadoDesejado {
  const mensagem = registro(valor, 'mensagem de governança');
  if (mensagem.tipo !== TIPO_DA_MENSAGEM) throw new ErroValidacao(`Mensagem de governança com tipo inválido: ${String(mensagem.tipo)}`);
  const bruto = registro(mensagem.estado, 'estado');
  const desconhecida = Object.keys(bruto).find((chave) => !CHAVES_DE_CONFIGURACAO.some((conhecida) => conhecida === chave));
  if (desconhecida !== undefined) throw new ErroValidacao(`Configuração desconhecida no estado desejado: ${desconhecida}`);
  const estado: { -readonly [K in keyof ValoresDeConfiguracao]?: ValoresDeConfiguracao[K] } = {};
  if (bruto.estrategiaForcada !== undefined) estado.estrategiaForcada = estrategia(bruto.estrategiaForcada);
  if (bruto.cacheLigado !== undefined) estado.cacheLigado = booleano(bruto.cacheLigado, 'cacheLigado');
  if (bruto.cacheTtlMs !== undefined) estado.cacheTtlMs = inteiro(bruto.cacheTtlMs, 'cacheTtlMs', 0, MAIOR_TTL_MS);
  if (bruto.cacheTamanho !== undefined) estado.cacheTamanho = inteiro(bruto.cacheTamanho, 'cacheTamanho', 0, MAIOR_CACHE);
  if (bruto.compressaoNivel !== undefined) estado.compressaoNivel = inteiro(bruto.compressaoNivel, 'compressaoNivel', 0, NIVEL_DE_COMPRESSAO_MAXIMO);
  if (bruto.nivelLog !== undefined) estado.nivelLog = nivelDeLog(bruto.nivelLog);
  if (bruto.amostragem !== undefined) estado.amostragem = fracao(bruto.amostragem, 'amostragem');
  return estado;
}

function registro(valor: unknown, contexto: string): Readonly<Record<string, unknown>> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) throw new ErroValidacao(`${contexto} deve ser um objeto`);
  return Object.fromEntries(Object.entries(valor));
}

function estrategia(valor: unknown): TipoEstrategia | null {
  if (valor === null) return null;
  const tipo = TIPOS_ESTRATEGIA.find((conhecido) => conhecido === valor);
  if (tipo === undefined) throw new ErroValidacao(`estrategiaForcada inválida: ${String(valor)}`);
  return tipo;
}

function booleano(valor: unknown, campo: string): boolean {
  if (typeof valor !== 'boolean') throw new ErroValidacao(`${campo} deve ser booleano`);
  return valor;
}

function inteiro(valor: unknown, campo: string, minimo: number, maximo: number): number {
  if (typeof valor !== 'number' || !Number.isInteger(valor) || valor < minimo || valor > maximo) {
    throw new ErroValidacao(`${campo} deve ser inteiro entre ${minimo} e ${maximo}`);
  }
  return valor;
}

function fracao(valor: unknown, campo: string): number {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0 || valor > 1) throw new ErroValidacao(`${campo} deve ser um número entre 0 e 1`);
  return valor;
}

function nivelDeLog(valor: unknown): NivelDeLog {
  const nivel = NIVEIS_DE_LOG.find((conhecido) => conhecido === valor);
  if (nivel === undefined) throw new ErroValidacao(`nivelLog inválido: ${String(valor)}`);
  return nivel;
}

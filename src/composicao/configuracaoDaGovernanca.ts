import { TIPOS_ESTRATEGIA, type TipoEstrategia } from '../domain/entities/Projeto';
import type { OpcoesRegraDeCache } from '../governanca/regras/RegraDeCache';
import type { OpcoesRegraDeLatencia } from '../governanca/regras/RegraDeLatencia';
import type { OpcoesRegraDeReplicas } from '../governanca/regras/RegraDeReplicas';
import type { OpcoesRegraDeVolume } from '../governanca/regras/RegraDeVolume';
import { TAMANHO_MAXIMO_CACHE_PADRAO, TTL_CACHE_PADRAO_MS } from '../strategies/decoradores/CacheDecorator';
import { HOST_PADRAO, LeitorDeAmbiente, MAIOR_INTERVALO_MS, NIVEIS_DE_LOG, RABBITMQ_URL_PADRAO, type Ambiente, type NivelDeLog } from './configuracao';

export const PORTA_DA_GOVERNANCA = 3004;
const SEGUNDO_MS = 1000;
const MEGABYTE = 1024 * 1024;
const MAIOR_EM_SEGUNDOS = Math.floor(MAIOR_INTERVALO_MS / SEGUNDO_MS);
const ESTRATEGIA_MAIS_RAPIDA: TipoEstrategia = 'ORCAMENTO_REDUZIDO';

export interface ConfiguracaoDaGovernanca {
  porta: number;
  host: string;
  nivelLog: NivelDeLog;
  rabbitmqUrl: string;
  prometheusUrl: string;
  dockerSocket: string;
  intervaloMs: number;
  latencia: OpcoesRegraDeLatencia;
  cache: OpcoesRegraDeCache;
  replicas: OpcoesRegraDeReplicas;
  volume: OpcoesRegraDeVolume;
}

export function lerConfiguracaoDaGovernanca(ambiente: Ambiente): ConfiguracaoDaGovernanca {
  const leitor = new LeitorDeAmbiente(ambiente);
  const segundos = (nome: string, padrao: number, minimo = 1): number => leitor.inteiro(nome, padrao, minimo, MAIOR_EM_SEGUNDOS) * SEGUNDO_MS;
  const cooldownMs = segundos('GOVERNANCA_COOLDOWN_S', 300, 0);
  const configuracao: ConfiguracaoDaGovernanca = {
    porta: leitor.inteiro('PORT', PORTA_DA_GOVERNANCA, 1, 65535),
    host: leitor.texto('HOST', HOST_PADRAO),
    nivelLog: leitor.opcao('LOG_LEVEL', NIVEIS_DE_LOG, 'info'),
    rabbitmqUrl: leitor.urlDoRabbitMq('RABBITMQ_URL', RABBITMQ_URL_PADRAO),
    prometheusUrl: leitor.urlOpcional('PROMETHEUS_URL') ?? 'http://prometheus:9090',
    dockerSocket: leitor.texto('DOCKER_SOCKET', '/var/run/docker.sock'),
    intervaloMs: segundos('GOVERNANCA_INTERVALO_S', 30),
    latencia: {
      limiteS: leitor.decimal('GOVERNANCA_LATENCIA_LIMITE_S', 2, 0, 3600),
      janelaMs: segundos('GOVERNANCA_LATENCIA_JANELA_S', 300, 0),
      estrategia: leitor.opcao('GOVERNANCA_ESTRATEGIA_RAPIDA', TIPOS_ESTRATEGIA, ESTRATEGIA_MAIS_RAPIDA),
      fatorDeRetorno: 0.5,
    },
    cache: {
      acertoMinimo: leitor.decimal('GOVERNANCA_CACHE_ACERTO_MIN', 0.3, 0, 1),
      acertoMaximo: leitor.decimal('GOVERNANCA_CACHE_ACERTO_MAX', 0.8, 0, 1),
      ttlBaseMs: TTL_CACHE_PADRAO_MS,
      ttlPassoMs: leitor.inteiro('GOVERNANCA_CACHE_TTL_PASSO_MS', 30000, 1, MAIOR_INTERVALO_MS),
      ttlMinimoMs: leitor.inteiro('GOVERNANCA_CACHE_TTL_MIN_MS', 10000, 0, MAIOR_INTERVALO_MS),
      ttlMaximoMs: leitor.inteiro('GOVERNANCA_CACHE_TTL_MAX_MS', 600000, 1, MAIOR_INTERVALO_MS),
      tamanhoBase: TAMANHO_MAXIMO_CACHE_PADRAO,
      tamanhoPasso: leitor.inteiro('GOVERNANCA_CACHE_TAMANHO_PASSO', 256, 1, 1_000_000),
      tamanhoMaximo: leitor.inteiro('GOVERNANCA_CACHE_TAMANHO_MAX', 4096, 1, 1_000_000),
      cooldownMs,
    },
    replicas: {
      cpuAlta: leitor.decimal('GOVERNANCA_CPU_ALTA', 0.7, 0, 64),
      cpuBaixa: leitor.decimal('GOVERNANCA_CPU_BAIXA', 0.3, 0, 64),
      janelaMs: segundos('GOVERNANCA_CPU_JANELA_S', 600, 0),
      maximoDeReplicas: leitor.inteiro('GOVERNANCA_REPLICAS_MAX', 3, 0, 10),
      cooldownMs,
    },
    volume: {
      limiteBytes: leitor.inteiro('GOVERNANCA_VOLUME_MAX_MB', 5120, 1, 10_000_000) * MEGABYTE,
      volumes: leitor
        .texto('GOVERNANCA_VOLUMES', 'loki-dados,jaeger-dados,prometheus-dados')
        .split(',')
        .map((nome) => nome.trim())
        .filter((nome) => nome !== ''),
      amostragemReduzida: leitor.decimal('GOVERNANCA_AMOSTRAGEM_REDUZIDA', 0.1, 0, 1),
      nivelReduzido: 'warn',
      fatorDeRestauracao: 0.7,
    },
  };
  leitor.confirmar();
  return configuracao;
}

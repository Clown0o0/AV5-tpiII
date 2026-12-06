export class JanelaSustentada {
  private desde: number | undefined;

  constructor(private readonly duracaoMs: number) {}

  observar(condicao: boolean, agoraMs: number): boolean {
    if (!condicao) {
      this.desde = undefined;
      return false;
    }
    this.desde ??= agoraMs;
    return agoraMs - this.desde >= this.duracaoMs;
  }

  reiniciar(): void {
    this.desde = undefined;
  }
}

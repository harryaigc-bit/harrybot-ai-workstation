/** CPU timings only. These never assert GPU presentation or view convergence. */
export class OperationMetrics {
  private readonly samples: { phase: string; milliseconds: number }[] = [];
  run<T>(phase: string, operation: () => T): T {
    const started = performance.now();
    try {
      return operation();
    } finally {
      this.samples.push({ phase, milliseconds: performance.now() - started });
      if (this.samples.length > 256) this.samples.shift();
    }
  }
  async runAsync<T>(phase: string, operation: () => Promise<T>): Promise<T> {
    const started = performance.now();
    try {
      return await operation();
    } finally {
      this.samples.push({ phase, milliseconds: performance.now() - started });
      if (this.samples.length > 256) this.samples.shift();
    }
  }
  snapshot(): readonly { phase: string; milliseconds: number }[] {
    return this.samples.map((s) => ({ ...s }));
  }
}

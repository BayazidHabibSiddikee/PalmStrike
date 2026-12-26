/** Local presentation clock. Server knockout and respawn flags remain authoritative. */
export class KnockoutPresentation {
  private readonly elapsed = new Map<string, number>();

  isDown(id: string): boolean {
    return this.elapsed.has(id);
  }

  update(id: string, down: boolean, dt: number): number {
    if (!down) {
      this.elapsed.delete(id);
      return 0;
    }
    const time = Math.min(1, (this.elapsed.get(id) ?? 0) +
      (Number.isFinite(dt) ? Math.max(0, dt) : 0));
    this.elapsed.set(id, time);
    return time;
  }

  retain(remoteIds: ReadonlySet<string>, selfId: string): void {
    for (const id of this.elapsed.keys()) {
      if (id !== selfId && !remoteIds.has(id)) this.elapsed.delete(id);
    }
  }

  clear(): void {
    this.elapsed.clear();
  }
}

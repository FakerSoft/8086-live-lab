/** 1 MB byte-addressable physical memory (20-bit address bus). */
export const MEM_SIZE = 0x100000;
export const ADDR_MASK = 0xfffff;

export class Memory {
  readonly bytes = new Uint8Array(MEM_SIZE);

  read8(addr: number): number {
    return this.bytes[addr & ADDR_MASK];
  }
  write8(addr: number, v: number): void {
    this.bytes[addr & ADDR_MASK] = v & 0xff;
  }
  clear(): void {
    this.bytes.fill(0);
  }
}

/** Physical address = segment × 10H + offset, wrapped to 20 bits like the 8086. */
export function physAddr(seg: number, off: number): number {
  return (((seg & 0xffff) << 4) + (off & 0xffff)) & ADDR_MASK;
}

/** I/O space: 64K byte ports. Unwritten ports read FFH (floating bus). */
export class IOSpace {
  readonly ports = new Map<number, number>();
  read8(port: number): number {
    return this.ports.get(port & 0xffff) ?? 0xff;
  }
  peek(port: number): number | undefined {
    return this.ports.get(port & 0xffff);
  }
  write8(port: number, v: number): void {
    this.ports.set(port & 0xffff, v & 0xff);
  }
  restore(port: number, v: number | undefined): void {
    if (v === undefined) this.ports.delete(port & 0xffff);
    else this.ports.set(port & 0xffff, v);
  }
  clear(): void {
    this.ports.clear();
  }
}

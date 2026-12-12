// IndexedDB en mémoire pour tester la persistance sans navigateur.
import "fake-indexeddb/auto";

// Node ≥ 25 expose un `localStorage` global expérimental, incomplet sans --localstorage-file,
// qui masque celui de happy-dom. On installe un Storage en mémoire conforme.
class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

if (typeof (globalThis.localStorage as Partial<Storage> | undefined)?.clear !== "function") {
  Object.defineProperty(globalThis, "localStorage", {
    value: new MemoryStorage(),
    configurable: true,
    writable: true,
  });
}

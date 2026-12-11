/**
 * Registre des Object URLs (S-06, menace T11).
 *
 * Chaque URL `blob:` créée par l'application passe par ici et est révoquée dès qu'elle
 * n'est plus utile. Le compteur `size` est exposé dans le panneau Diagnostic et vérifié
 * par les tests.
 */
export class ObjectUrlRegistry {
  private readonly urls = new Map<string, string>();

  /** Crée (ou remplace) l'URL associée à une clé ; l'ancienne est révoquée. */
  set(key: string, blob: Blob): string {
    this.revoke(key);
    const url = URL.createObjectURL(blob);
    this.urls.set(key, url);
    return url;
  }

  get(key: string): string | undefined {
    return this.urls.get(key);
  }

  /** Renvoie l'URL existante ou en crée une. */
  ensure(key: string, blob: Blob): string {
    return this.urls.get(key) ?? this.set(key, blob);
  }

  revoke(key: string): void {
    const url = this.urls.get(key);
    if (url !== undefined) {
      URL.revokeObjectURL(url);
      this.urls.delete(key);
    }
  }

  revokeAll(): void {
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }

  get size(): number {
    return this.urls.size;
  }
}

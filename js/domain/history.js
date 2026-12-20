// Pilha de desfazer/refazer (porta de EditHistory.kt).

export class History {
  constructor(initial, limit = 500) {
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
    this.current = initial;
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  /** Registra next como novo estado. Com merge, agrupa na entrada anterior (digitação contínua). */
  push(next, merge) {
    if (!merge || this.undoStack.length === 0) {
      this.undoStack.push(this.current);
      if (this.undoStack.length > this.limit) this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this.current = next;
  }
  /** Atualiza o estado atual sem criar ponto de desfazer (ex.: só a seleção mudou). */
  replaceCurrent(next) { this.current = next; }
  undo() {
    if (!this.undoStack.length) return null;
    const previous = this.undoStack.pop();
    this.redoStack.push(this.current);
    this.current = previous;
    return previous;
  }
  redo() {
    if (!this.redoStack.length) return null;
    const next = this.redoStack.pop();
    this.undoStack.push(this.current);
    this.current = next;
    return next;
  }
}

export const EditKind = Object.freeze({ INSERT: 'INSERT', DELETE: 'DELETE', REPLACE: 'REPLACE' });

/** Decide quando a digitação vira um novo passo de desfazer (por palavra e por pausa). */
export const EditCoalescing = {
  WINDOW_MS: 1000,
  classify(old, next) {
    if (next.length > old.length) return EditKind.INSERT;
    if (next.length < old.length) return EditKind.DELETE;
    return EditKind.REPLACE;
  },
  firstDiff(a, b) {
    const n = Math.min(a.length, b.length);
    let i = 0;
    while (i < n && a[i] === b[i]) i++;
    return i;
  },
  canMerge(previous, old, next, elapsedMs) {
    const kind = this.classify(old, next);
    if (previous == null || previous !== kind || kind === EditKind.REPLACE) return false;
    if (elapsedMs > this.WINDOW_MS) return false;
    if (Math.abs(next.length - old.length) !== 1) return false; // colar/autocorreção = passo próprio
    if (kind === EditKind.INSERT && /\s/.test(next[this.firstDiff(old, next)])) return false;
    return true;
  },
};

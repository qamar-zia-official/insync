/** Injected id source. Ids are opaque, random and unguessable. */
export interface IdGenerator {
  next(): string;
}

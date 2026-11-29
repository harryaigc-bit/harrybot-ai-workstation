let readModel: () => string | null = () => null;

/** Share the assistant's last submitted model, never its conversation or credentials. */
export function registerCodexModelPreference(reader: () => string | null): () => void {
  readModel = reader;
  return () => {
    if (readModel === reader) readModel = () => null;
  };
}
export function preferredCodexModel(): string | null {
  return readModel();
}

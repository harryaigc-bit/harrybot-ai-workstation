let readModel: () => string | null = () => null;
export function registerCodexModelPreference(reader: () => string | null): () => void {
  readModel = reader;
  return () => {
    if (readModel === reader) readModel = () => null;
  };
}
export function preferredCodexModel(): string | null {
  return readModel();
}

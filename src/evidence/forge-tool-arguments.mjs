// Forge can return tool arguments as JSON text or as an already decoded object.
export function decodeToolArguments(value) {
  if (typeof value === 'string') {
    if (Buffer.byteLength(value) > 16_384) return null;
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

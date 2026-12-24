import type { ExecutionContext } from "../context.js";
function validate(v: unknown, depth = 0): void {
  if (depth > 63) throw Error("JSON exceeds the nesting limit");
  if (
    typeof v === "number" &&
    (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)))
  )
    throw Error("Use a string for numbers outside the safe range");
  if (v && typeof v === "object")
    for (const [key, item] of Object.entries(v)) {
      if (key.startsWith("\0")) throw Error("Invalid JSON property");
      validate(item, depth + 1);
    }
}
export class JsonDocument {
  private readonly encoded: string;
  constructor(value: unknown) {
    validate(value);
    this.encoded = JSON.stringify(value);
  }
  value(): unknown {
    return JSON.parse(this.encoded);
  }
  at(pointer: string) {
    let v = this.value();
    if (!pointer) return v;
    if (!pointer.startsWith("/") || /~(?![01])/.test(pointer))
      throw Error("Use a JSON pointer such as /items/0/name");
    for (const token of pointer.slice(1).split("/")) {
      const key = token.replaceAll("~1", "/").replaceAll("~0", "~");
      if (
        !v ||
        typeof v !== "object" ||
        !Object.hasOwn(v, key) ||
        (Array.isArray(v) && !/^(0|[1-9]\d*)$/.test(key))
      )
        throw Error("JSON pointer did not match a value.");
      v = (v as Record<string, unknown>)[key];
    }
    return v;
  }
}
export function encode(value: unknown, pretty = false) {
  function convert(item: unknown): unknown {
    if (item instanceof JsonDocument) return item.value();
    if (Array.isArray(item)) return item.map(convert);
    if (typeof item === "object")
      throw Error("Provide an explicit JSON representation for object outputs");
    return item;
  }
  const raw = convert(value);
  validate(raw);
  return JSON.stringify(raw, null, pretty ? 4 : 0);
}
export function extract(c: ExecutionContext) {
  const value = c
    .getObject("document", JsonDocument)
    .at(c.getString("pointer"));
  return {
    value: new JsonDocument(value),
    text: typeof value === "string" ? value : JSON.stringify(value),
  };
}

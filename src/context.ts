import type { Project, Route, Spec, Values } from "@maduser/aldente/graph";
export type Ports = Record<string, unknown>;
export type Effect =
  | { kind: "preview"; id: string; value: string | Uint8Array }
  | { kind: "output" | "log"; id: string; title: string; value: string }
  | { kind: "file"; id: string; path: string; data: Blob; sidecar?: string }
  | { kind: "review"; id: string }
  | { kind: "display"; id: string; value: unknown };
export type Observer = (event: Effect) => void | Promise<void>;
export interface NodeDefinition {
  schema: Spec;
  execute: (context: ExecutionContext) => Ports | Promise<Ports>;
  any?: boolean;
}
export class ContractError extends Error {}
export class ExecutionContext {
  constructor(
    readonly id: string,
    readonly values: Readonly<Ports>,
    private connected: ReadonlySet<string>,
    readonly routes: readonly Route[],
    readonly workflow: Project,
    readonly inputs: Values,
    readonly emit: Observer,
  ) {}
  isConnected(name: string) {
    return this.connected.has(name);
  }
  get(name: string) {
    if (!Object.hasOwn(this.values, name))
      throw new ContractError("Unknown input " + name);
    return this.values[name];
  }
  getString(name: string) {
    const v = this.get(name);
    if (typeof v !== "string")
      throw new ContractError("Expected string " + name);
    return v;
  }
  getBool(name: string) {
    const v = this.get(name);
    if (typeof v !== "boolean")
      throw new ContractError("Expected boolean " + name);
    return v;
  }
  getNumber(name: string) {
    const v = this.get(name);
    if (typeof v !== "number" || !Number.isFinite(v))
      throw new ContractError("Expected number " + name);
    return v;
  }
  getInt(name: string) {
    const v = this.getNumber(name);
    if (!Number.isSafeInteger(v))
      throw new ContractError("Expected integer " + name);
    return v;
  }
  getObject<T>(name: string, type: abstract new (...args: never[]) => T): T {
    const v = this.get(name);
    if (!(v instanceof type))
      throw new ContractError("Unexpected object " + name);
    return v;
  }
  getList(name: string): readonly unknown[] {
    const v = this.get(name);
    if (!Array.isArray(v))
      throw new ContractError("Expected collection " + name);
    return v;
  }
}
export class NodeError {
  constructor(
    readonly node: string,
    readonly type: string,
    readonly inputs: Readonly<Ports>,
    readonly cause: Error,
  ) {}
  get message() {
    return this.cause.message;
  }
  get exception() {
    return this.cause.name;
  }
}
export class PdfDocument {
  constructor(readonly bytes: Uint8Array) {
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-")
      throw Error("Invalid PDF");
  }
}
export class PngImage {
  constructor(readonly bytes: Uint8Array) {
    if (
      bytes.length < 33 ||
      ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v) ||
      new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(
        bytes.length - 8,
      ) !== 0x49454e44
    )
      throw Error("Invalid PNG");
  }
}
export type Signals = Record<string, (value: unknown) => boolean>;

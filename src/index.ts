import { need } from "@maduser/aldente-app/graph";
import {
  accepts,
  graphEngine,
  type Values,
  type Socket,
} from "@maduser/aldente-app/graph";
import { builtins } from "./catalog.js";
import {
  ContractError,
  ExecutionContext,
  NodeError,
  PdfDocument,
  PngImage,
  type Observer,
  type Ports,
  type Signals,
  type NodeDefinition,
} from "./context.js";
import { plan, type Step } from "./plan.js";
import { standardNodes } from "./nodes/index.js";
export { encode } from "./nodes/json.js";
import { JsonDocument } from "./nodes/json.js";
export * from "./context.js";
export { JsonDocument, standardNodes, builtins };

const signals: Signals = {
  string: (x) => typeof x === "string",
  int: Number.isSafeInteger,
  float: Number.isFinite,
  bool: (x) => typeof x === "boolean",
  "Maduser\\Aldente\\Graph\\JsonDocument": (x) => x instanceof JsonDocument,
  "Maduser\\Aldente\\Graph\\PdfDocument": (x) => x instanceof PdfDocument,
  "Maduser\\Aldente\\Graph\\NodeError": (x) => x instanceof NodeError,
  GdImage: (x) => x instanceof PngImage,
};
export function createRuntime(
  custom: Record<string, NodeDefinition> = {},
  types: Signals = {},
) {
  for (const id of Object.keys(custom))
    if (Object.hasOwn(standardNodes, id) || id in Object.prototype)
      throw Error("Reserved node " + id);
  for (const type of Object.keys(types))
    if (type in signals) throw Error("Reserved type " + type);
  const nodes = { ...standardNodes, ...custom },
    validators = { ...signals, ...types };
  const catalog = Object.fromEntries(
    Object.entries(nodes).map(([id, n]) => [id, n.schema]),
  );
  const engine = graphEngine(catalog);
  function valid(t: string, v: unknown): boolean {
    if (t === "sequence<$T>")
      return Array.isArray(v) || v instanceof JsonDocument;
    if (t.startsWith("list<"))
      return (
        Array.isArray(v) &&
        v.length <= 100000 &&
        v.every((x) => valid(t.slice(5, -1), x))
      );
    return (
      Object.hasOwn(validators, t) &&
      need(validators[t], "Missing runtime binding")(v)
    );
  }
  function check(id: string, p: Socket, v: unknown) {
    if (!valid(p.signal, v))
      throw new ContractError(id + "." + p.id + " expected " + p.signal);
  }
  function controls(s: Step, values: Ports) {
    for (const field of s.spec.controls)
      if (
        Object.hasOwn(values, field.key) &&
        !accepts(field, values[field.key])
      )
        throw new ContractError(s.node.id + " · Invalid " + field.label);
  }
  async function run(
    raw: unknown,
    emit: Observer = () => {},
    inputs: Values = {},
  ) {
    const doc = engine.parse(raw),
      { steps, scopes, outputs } = plan(engine, doc, inputs);
    for (const step of steps.values()) {
      controls(step, step.defaults);
      for (const p of step.spec.inputs)
        if (!step.sources.has(p.id) && p.signal !== "$R")
          check(step.node.id, p, step.defaults[p.id]);
    }
    let iterations = 10000,
      entries = 100000,
      remaining = 4 * 1024 * 1024,
      operations = 100000;
    const cache = new Map<string, Ports>(),
      pending = new Map<string, { error: Error; left: number }>();
    const read = (source: { node: string; port: string }) =>
      cache.get(source.node)?.[source.port];
    function account(v: unknown) {
      if (typeof v === "string")
        remaining -= new TextEncoder().encode(v).length;
      if (Array.isArray(v)) {
        entries -= v.length;
        if (entries < 0) throw new ContractError("Collection budget exceeded");
        v.forEach(account);
      }
      if (v instanceof JsonDocument)
        remaining -= JSON.stringify(v.value()).length;
      if (remaining < 0) throw new ContractError("Output budget exceeded");
    }
    async function evaluate(s: Step, values: Ports) {
      const { node, spec, sources } = s,
        id = node.id;
      controls(s, values);
      const context = new ExecutionContext(
        id,
        Object.freeze(values),
        new Set(sources.keys()),
        node.routes ?? spec.routing?.rows ?? [],
        doc,
        inputs,
        emit,
      );
      let out: Ports;
      try {
        out = await need(nodes[node.type], "Missing runtime binding").execute(
          context,
        );
      } catch (e) {
        if (e instanceof ContractError) throw e;
        const error = e instanceof Error ? e : Error(String(e));
        if (!s.handlers)
          throw Error(id + " · " + error.message, { cause: error });
        pending.set(id, { error, left: s.handlers });
        return { onError: new NodeError(id, node.type, values, error) };
      }
      const declared = spec.outputs.filter((p) => !p.errorPort);
      for (const name of Object.keys(out))
        if (!declared.some((p) => p.id === name))
          throw new ContractError(id + " returned undeclared " + name);
      const groups = new Map<string, number>();
      for (const p of declared) {
        const present = Object.hasOwn(out, p.id);
        if (p.group)
          groups.set(p.group, (groups.get(p.group) ?? 0) + Number(present));
        if (p.conditional && !present) continue;
        check(id, p, out[p.id]);
        account(out[p.id]);
      }
      if ([...groups.values()].some((n) => n !== 1))
        throw new ContractError("Expected one active route at " + id);
      return out;
    }
    async function loop(s: Step, collection: unknown) {
      const id = s.node.id,
        items =
          collection instanceof JsonDocument ? collection.value() : collection;
      if (!Array.isArray(items)) throw Error(id + " requires an array");
      if ((iterations -= items.length) < 0)
        throw Error("Iteration limit exceeded");
      const results: unknown[] = [],
        target = s.sources.get("return");
      for (const [index, item] of items.entries()) {
        const send =
          collection instanceof JsonDocument ? new JsonDocument(item) : item;
        cache.set(id, { send, index, count: items.length });
        const jump = await scope(id);
        if (jump === "loop_break_v1") break;
        if (!jump && target) {
          const v = read(target);
          if (v !== undefined) results.push(v);
        }
      }
      for (const member of need(scopes.get(id), "Missing runtime binding"))
        cache.delete(member);
      account(results);
      return { results, resultCount: results.length };
    }
    async function scope(scopeId: string) {
      const members = need(scopes.get(scopeId), "Missing runtime binding");
      let jump: string | undefined;
      for (const id of members) {
        if (--operations < 0) throw Error("Node execution limit exceeded");
        const s = need(steps.get(id), "Missing runtime binding"),
          values: Ports = {},
          handler = need(nodes[s.node.type], "Missing runtime binding");
        const ports = s.spec.inputs.filter((p) => p.signal !== "$R");
        let active = 0;
        for (const p of ports) {
          const src = s.sources.get(p.id);
          const v = src ? read(src) : s.defaults[p.id];
          if (v !== undefined) {
            check(id, p, v);
            values[p.id] = v;
            active++;
          }
        }
        for (const [key, v] of Object.entries(s.defaults))
          if (!s.sources.has(key)) values[key] = v;
        const skipped = handler.any ? !active : active !== ports.length;
        for (const source of s.sources.values()) {
          if (source.port !== "onError") continue;
          const failed = pending.get(source.node);
          if (!skipped) pending.delete(source.node);
          else if (failed && !--failed.left) throw failed.error;
        }
        if (skipped) {
          cache.set(id, {});
          continue;
        }
        cache.set(
          id,
          s.loop ? await loop(s, values.collection) : await evaluate(s, values),
        );
        if (["loop_break_v1", "loop_continue_v1"].includes(s.node.type)) {
          jump = s.node.type;
          break;
        }
      }
      for (const id of members) {
        const failure = pending.get(id);
        if (failure) throw failure.error;
      }
      return jump;
    }
    await scope("");
    return Object.fromEntries(
      outputs.flatMap((o) => {
        const v = read(o);
        return v === undefined ? [] : [[o.id, v]];
      }),
    );
  }
  return { ...engine, run };
}

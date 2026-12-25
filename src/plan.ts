import { need } from "@maduser/aldente-app/graph";
import {
  definition,
  find,
  loopLink,
  graphEngine,
  type Project,
  type Block,
  type Scene,
  type Spec,
  type Values,
} from "@maduser/aldente-app/graph";
import { target, type Endpoint } from "@maduser/aldente-app/compositions";
import type { Ports } from "./context.js";

export type Step = {
  node: Block;
  spec: Spec;
  sources: Map<string, Endpoint>;
  defaults: Ports;
  handlers: number;
  loop: boolean;
};
type Steps = Map<string, Step>;
function ordered(ids: Iterable<string>, deps: Map<string, Set<string>>) {
  const result: string[] = [],
    visited = new Set<string>(),
    visiting = new Set<string>();
  function add(id: string) {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw Error("Circular dependency at " + id);
    visiting.add(id);
    deps.get(id)?.forEach(add);
    visiting.delete(id);
    visited.add(id);
    result.push(id);
  }
  for (const id of ids) add(id);
  return result;
}
function address(
  doc: Project,
  e: Endpoint,
  side: "inputs" | "parameters" | "outputs",
): Endpoint {
  let g = doc.root,
    prefix = "";
  while (true) {
    const type = find(g, e.node).type;
    if (!doc.definitions.some((d) => d.id === type))
      return { node: prefix + e.node, port: e.port };
    const d = definition(doc, type);
    prefix += e.node + "/";
    g = d.graph;
    e = target(d[side], e.port);
  }
}
function wire(steps: Steps, g: Scene) {
  const loops = new Set([...steps].filter(([, s]) => s.loop).map(([id]) => id));
  const deps = new Map<string, Set<string>>();
  function depend(to: string, from: string) {
    if (!deps.has(to)) deps.set(to, new Set());
    need(deps.get(to), "Missing runtime binding").add(from);
  }
  for (const c of g.cables) {
    const { from, to } = c;
    need(steps.get(to.node), "Missing runtime binding").sources.set(
      to.port,
      from,
    );
    if (from.port === "onError")
      need(steps.get(from.node), "Missing runtime binding").handlers++;
    if (!loopLink(c, loops).feedback) depend(to.node, from.node);
  }
  const paths = new Map<string, string[]>(),
    scopes = new Map<string, string[]>([["", []]]);
  function path(e: Endpoint) {
    const p = need(paths.get(e.node), "Missing runtime binding");
    return loops.has(e.node) && ["send", "index", "count"].includes(e.port)
      ? [...p, e.node]
      : p;
  }
  const jump = (id: string) =>
    ["loop_break_v1", "loop_continue_v1"].includes(
      need(steps.get(id), "Missing runtime binding").node.type,
    );
  for (const id of ordered(steps.keys(), deps)) {
    const s = need(steps.get(id), "Missing runtime binding");
    let p: string[] = [];
    for (const [key, source] of s.sources) {
      if (s.loop && key === "return") continue;
      const other = path(source);
      if (p.some((x, i) => i < other.length && other[i] !== x))
        throw Error("Cannot join independent iterations at " + id);
      if (other.length > p.length) p = other;
    }
    if (s.loop) scopes.set(id, []);
    if (!p.length && jump(id))
      throw Error(id + " must be inside a For Each branch");
    paths.set(id, p);
    need(scopes.get(p.at(-1) ?? ""), "Missing runtime binding").push(id);
  }
  deps.clear();
  for (const c of g.cables) {
    const { from, to } = c,
      p = need(paths.get(to.node), "Missing runtime binding"),
      source = path(from);
    const link = loopLink(c, loops);
    if (link.feedback) {
      if (
        from.port === "onError" ||
        source.join("/") !== [...p, to.node].join("/")
      )
        throw Error(
          "Return must come from the current iteration of " + to.node,
        );
    } else if (!link.perItem) {
      if (from.port === "onError" && source.length !== p.length)
        throw Error("Handle errors in their own scope");
      depend(p[source.length] ?? to.node, from.node);
    }
  }
  for (const [scope, ids] of scopes)
    scopes.set(scope, ordered([...ids.filter(jump), ...ids], deps));
  return { scopes, path };
}
export function plan(
  engine: ReturnType<typeof graphEngine>,
  doc: Project,
  inputs: Values,
) {
  const g = engine.compile(doc),
    info = engine.describe(doc),
    steps: Steps = new Map();
  for (const node of g.nodes) {
    steps.set(node.id, {
      node,
      spec: info.instance(g, node),
      defaults: info.values(node),
      sources: new Map(),
      handlers: 0,
      loop: node.type === "for_each_v1",
    });
  }
  const { scopes, path } = wire(steps, g);
  const unused = new Set(Object.keys(inputs));
  for (const side of ["inputs", "parameters"] as const)
    for (const b of doc.interface?.[side] ?? []) {
      if (!unused.delete(b.id)) continue;
      const e = address(doc, b.target, side);
      need(steps.get(e.node), "Missing runtime binding").defaults[e.port] =
        inputs[b.id];
    }
  if (unused.size) throw Error("Unknown workflow input " + [...unused][0]);
  for (const { spec, node, defaults, sources, loop } of steps.values())
    for (const input of spec.inputs) {
      if (loop && input.id === "return") continue;
      if (!sources.has(input.id) && !Object.hasOwn(defaults, input.id))
        throw Error(node.id + " needs " + input.label);
      if (input.signal.includes("$T") && input.signal !== "sequence<$T>")
        throw Error("Choose an input type at " + node.id);
    }
  const outputs = (doc.interface?.outputs ?? []).map((b) => {
    const e = address(doc, b.target, "outputs");
    if (path(e).length)
      throw Error("Publish loop results instead of iteration outputs");
    return { ...e, id: b.id };
  });
  return { steps, scopes, outputs };
}

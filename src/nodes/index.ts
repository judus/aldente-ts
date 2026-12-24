import { builtins } from "../catalog.js";
import {
  ContractError,
  NodeError,
  PdfDocument,
  type ExecutionContext,
  type NodeDefinition,
} from "../context.js";
import { JsonDocument, encode, extract } from "./json.js";
import { save } from "./files.js";

function compare(c: ExecutionContext) {
  const a = c.get("left"),
    b = c.get("right"),
    op = c.getString("operator");
  if (op === "eq" || op === "ne")
    return { result: op === "eq" ? a === b : a !== b };
  if (!(
    (typeof a === "number" && typeof b === "number") ||
    (typeof a === "string" && typeof b === "string")
  ))
    throw Error("Ordering requires numbers or strings");
  const order = a === b ? 0 : a < b ? -1 : 1;
  return {
    result:
      op === "lt"
        ? order < 0
        : op === "le"
          ? order <= 0
          : op === "gt"
            ? order > 0
            : order >= 0,
  };
}
const handlers: Record<keyof typeof builtins, NodeDefinition["execute"]> = {
  text_v1: (c) => ({ result: c.getString("text") }),
  integer_v1: (c) => ({ result: c.getInt("value") }),
  case_v1: (c) => ({
    result: c.getBool("uppercase")
      ? c.getString("text").toUpperCase()
      : c.getString("text").toLowerCase(),
  }),
  length_v1: (c) => ({ result: [...c.getString("text")].length }),
  join_v1: (c) => ({
    result:
      c.getString("first") + c.getString("separator") + c.getString("second"),
  }),
  preview_text_v1: async (c) => {
    const result = c.getString("text");
    await c.emit({ kind: "preview", id: c.id, value: result });
    return { result };
  },
  output_text_v1: async (c) => {
    const result = c.getString("text");
    await c.emit({
      kind: "output",
      id: c.id,
      title: "Output text",
      value: result,
    });
    return { result };
  },
  json_decode_v1: (c) => ({
    document: new JsonDocument(JSON.parse(c.getString("json"))),
  }),
  json_encode_v1: (c) => ({
    json: encode(c.get("value"), c.getBool("pretty")),
  }),
  json_extract_v1: extract,
  compare_v1: compare,
  if_else_v1: (c) => ({
    [c.getBool("condition") ? "true" : "false"]: c.get("value"),
  }),
  select_v1: (c) => ({
    result: c.get(c.getBool("condition") ? "ifTrue" : "ifFalse"),
  }),
  switch_v1: (c) => ({
    [c.routes.find((x) => x.value === c.getString("selector"))?.id ??
    "default"]: c.get("value"),
  }),
  map_v1: (c) => ({
    result:
      c.routes.find((x) => x.label === c.getString("key"))?.value ??
      c.getString("fallback"),
  }),
  merge_v1: (c) => {
    const active = Object.values(c.values);
    if (active.length !== 1)
      throw Error("Merge requires exactly one active input");
    return { result: active[0] };
  },
  coalesce_v1: (c) => ({ result: Object.values(c.values)[0] }),
  collect_v1: (c) => {
    const result = Object.values(c.values);
    return { result, count: result.length };
  },
  flatten_v1: (c) => {
    const results = c.getList("collection").flat();
    return { results, count: results.length };
  },
  for_each_v1: () => {
    throw new ContractError("For Each requires an iteration");
  },
  loop_break_v1: () => ({}),
  loop_continue_v1: () => ({}),
  raise_error_v1: (c) => {
    throw Error(c.getString("message"));
  },
  error_details_v1: (c) => {
    const error = c.getObject("error", NodeError);
    return {
      error,
      node: error.node,
      code: "0",
      message: error.message,
      exception: error.exception,
    };
  },
  fail_workflow_v1: (c) => {
    const e = c.getObject("error", NodeError);
    throw new ContractError("Workflow failed at " + e.node + " · " + e.message);
  },
  log_error_v1: async (c) => {
    const error = c.getObject("error", NodeError);
    await c.emit({
      kind: "log",
      id: c.id,
      title: "Error at " + error.node,
      value: error.exception + " · " + error.message,
    });
    return { error };
  },
  preview_pdf_v1: async (c) => {
    const pdf = c.getObject("document", PdfDocument);
    await c.emit({ kind: "preview", id: c.id, value: pdf.bytes });
    if (c.getBool("pause")) await c.emit({ kind: "review", id: c.id });
    return { pdf };
  },
  save_pdf_v1: save("pdf"),
  save_text_v1: save("txt"),
  save_png_v1: save("png"),
};
export const standardNodes: Record<string, NodeDefinition> = Object.fromEntries(
  (Object.keys(handlers) as (keyof typeof handlers)[]).map((id) => [
    id,
    {
      schema: builtins[id],
      execute: handlers[id],
      any: ["merge_v1", "coalesce_v1", "collect_v1"].includes(id),
    },
  ]),
);

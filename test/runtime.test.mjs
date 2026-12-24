import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createRuntime,
  builtins,
  PngImage,
  PdfDocument,
} from "../dist/index.js";
const runtime = createRuntime();
function graph(nodes, links) {
  return {
    format: 1,
    definitions: [],
    root: {
      nodes: Object.entries(nodes).map(([id, data]) => {
        const [type, values = {}, extra = {}] = Array.isArray(data)
          ? data
          : [data];
        return {
          id,
          type: type + "_v1",
          position: { x: 0, y: 0 },
          values,
          ...extra,
        };
      }),
      cables: links.map((s) => {
        const [from, to] = s.split(" ").map((x) => {
          const [node, port] = x.split(".");
          return { node, port };
        });
        return { from, to };
      }),
    },
  };
}
async function events(doc, r = runtime) {
  const effects = [];
  await r.run(doc, (e) => {
    effects.push(e);
  });
  return effects;
}
const text = (text) => ["text", { text }];
test("the standard registry and the scalar control contract", async () => {
  assert.equal(Object.keys(builtins).length, 30);
  const doc = graph(
    {
      a: text("🌊ß"),
      b: "case",
      c: "length",
      d: "integer",
      e: "compare",
      f: "select",
      g: "preview_text",
      h: "output_text",
      i: "join",
    },
    [
      "a.result b.text",
      "b.result c.text",
      "c.result e.left",
      "d.result e.right",
      "e.result f.condition",
      "a.result f.ifTrue",
      "b.result f.ifFalse",
      "f.result g.text",
      "g.result i.first",
      "b.result i.second",
      "i.result h.text",
    ],
  );
  assert.deepEqual(
    (await events(doc)).map((x) => x.value),
    ["🌊SS", "🌊SS 🌊SS"],
  );
  doc.interface = {
    inputs: [],
    parameters: [{ id: "limit", target: { node: "d", port: "value" } }],
    outputs: [{ id: "result", target: { node: "h", port: "result" } }],
  };
  assert.deepEqual(await runtime.run(doc, undefined, { limit: 3 }), {
    result: "🌊ß 🌊SS",
  });
  await assert.rejects(runtime.run(doc, undefined, { limit: 1.5 }), /Invalid/);
  doc.root.cables.pop();
  await assert.rejects(runtime.run(doc), /needs/);
});
test("inactive inputs stay inactive, coalesce uses route order and merge rejects ambiguity", async () => {
  const doc = graph(
    {
      a: text("a"),
      b: text("b"),
      gate: "if_else",
      switch: "switch",
      m: "merge",
      n: "coalesce",
      map: "map",
      out: "output_text",
    },
    [
      "a.result gate.value",
      "gate.true switch.value",
      "switch.case_a m.a",
      "gate.false m.b",
      "b.result n.b",
      "m.result n.a",
      "n.result map.key",
      "map.result out.text",
    ],
  );
  assert.equal((await events(doc))[0].value, "A");
  doc.root.nodes.find((n) => n.id === "m").type = "coalesce_v1";
  doc.root.nodes.find((n) => n.id === "n").type = "merge_v1";
  await assert.rejects(runtime.run(doc), /exactly one/);
});
test("structured errors, skipped handlers, logs and explicit failure", async () => {
  const doc = graph(
    {
      bad: ["raise_error", { message: "broken" }, { onError: true }],
      info: "error_details",
      log: "log_error",
      out: "output_text",
    },
    ["bad.onError info.error", "info.error log.error", "info.message out.text"],
  );
  assert.deepEqual(
    (await events(doc)).map((x) => x.value),
    ["Error · broken", "broken"],
  );
  doc.root.nodes.find((n) => n.id === "log").type = "fail_workflow_v1";
  await assert.rejects(runtime.run(doc), /Workflow failed/);
  await assert.rejects(
    runtime.run(graph({ bad: "raise_error" }, [])),
    /Something went wrong/,
  );
});
test("JSON documents support null, escaped pointer segments and ordered iteration", async () => {
  const doc = graph(
    {
      j: ["json_decode", { json: '[{"a/b":null},{"a/b":"🌊"}]' }],
      loop: "for_each",
      x: ["json_extract", { pointer: "/a~1b" }],
      end: "json_encode",
      out: "output_text",
    },
    [
      "j.document loop.collection",
      "loop.send x.document",
      "x.value loop.return",
      "loop.results end.value",
      "end.json out.text",
    ],
  );
  assert.equal((await events(doc))[0].value, '[null,"🌊"]');
  doc.root.nodes[2].values.pointer = "/missing";
  await assert.rejects(runtime.run(doc), /pointer/);
});
test("jump before sibling effects, implicit returns and nested list flattening", async () => {
  for (const [jump, result] of [
    ["loop_continue", '["a","c"]'],
    ["loop_break", '["a"]'],
  ]) {
    const doc = graph(
      {
        a: text("a"),
        b: text("b"),
        c: text("c"),
        items: [
          "collect",
          {},
          {
            routes: ["a", "b", "c"].map((id) => ({ id, label: id, value: "" })),
          },
        ],
        loop: "for_each",
        same: "compare",
        gate: "if_else",
        take: jump,
        echo: "output_text",
        rows: "collect",
        flat: "flatten",
        encode: "json_encode",
        out: "output_text",
      },
      [
        "a.result items.a",
        "b.result items.b",
        "c.result items.c",
        "items.result loop.collection",
        "loop.send same.left",
        "b.result same.right",
        "same.result gate.condition",
        "loop.send gate.value",
        "gate.true take.trigger",
        "loop.send echo.text",
        "echo.result loop.return",
        "loop.results rows.a",
        "loop.results rows.b",
        "rows.result flat.collection",
        "flat.results encode.value",
        "encode.json out.text",
      ],
    );
    const values = (await events(doc)).map((o) => o.value);
    assert.deepEqual(values.slice(0, -1), JSON.parse(result));
    assert.deepEqual(JSON.parse(values.at(-1)), [
      ...JSON.parse(result),
      ...JSON.parse(result),
    ]);
  }
});
test("review suspends before storage, sidecar contains snapshot, PNG metadata and filename checks", async () => {
  const doc = graph(
    {
      in: "files",
      p: "preview_pdf",
      save: ["save_pdf", { workflow: "sidecar" }],
      image: ["save_png", { workflow: "embedded" }],
      s: text("hello"),
      t: ["save_text", { filename: "hello.txt" }],
    },
    [
      "in.pdf p.document",
      "p.pdf save.pdf",
      "in.image image.image",
      "s.result t.text",
    ],
  );
  const r = createRuntime({
    files_v1: {
      schema: {
        inputs: [],
        controls: [],
        category: "test",
        title: "files",
        outputs: [
          {
            id: "pdf",
            label: "doc",
            signal: builtins.preview_pdf_v1.inputs[0].signal,
          },
          { id: "image", label: "png", signal: "GdImage" },
        ],
      },
      execute: () => ({
        pdf: new PdfDocument(new TextEncoder().encode("%PDF-fixture")),
        image: new PngImage(
          Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
            "base64",
          ),
        ),
      }),
    },
  });
  const list = [];
  await r.run(doc, async (e) => {
    if (e.kind === "review") {
      await Promise.resolve();
      assert.deepEqual(
        list.map((i) => i.kind),
        ["preview"],
      );
    }
    list.push(e);
  });
  const files = list.filter((e) => e.kind === "file");
  assert.deepEqual(JSON.parse(files[0].sidecar), { ...doc, runInputs: {} });
  assert.match(await files[1].data.text(), /aldente.workflow/);
  assert.equal(await files[2].data.text(), "hello");
  doc.root.nodes.at(-1).values.filename = "../bad.txt";
  await assert.rejects(r.run(doc), /relative filename/);
});
test("nested iteration scopes return typed lists and reject crossing independent sends", async () => {
  const doc = graph(
    {
      j: ["json_decode", { json: '[["a","b"],[],["🌊"]]' }],
      outer: "for_each",
      inner: "for_each",
      extract: ["json_extract", { pointer: "" }],
      length: "length",
      flatten: "flatten",
      encode: "json_encode",
      out: "output_text",
    },
    [
      "j.document outer.collection",
      "outer.send inner.collection",
      "inner.send extract.document",
      "extract.text length.text",
      "length.result inner.return",
      "inner.results outer.return",
      "outer.results flatten.collection",
      "flatten.results encode.value",
      "encode.json out.text",
    ],
  );
  assert.equal((await events(doc))[0].value, "[1,1,1]");
  doc.root.cables[1].from = { node: "j", port: "document" };
  await assert.rejects(runtime.run(doc), /current iteration/);
});
test("custom nodes check concrete outputs before downstream effects", async () => {
  const r = createRuntime({
    invalid_v1: { schema: builtins.text_v1, execute: () => ({ result: 100 }) },
  });
  const seen = [];
  await assert.rejects(
    r.run(
      graph({ source: "invalid", out: "output_text" }, [
        "source.result out.text",
      ]),
      (event) => {
        seen.push(event);
      },
    ),
    /expected string/,
  );
  assert.equal(seen.length, 0);
});
test("an error with only an inactive handler is still fatal", async () => {
  const handler = {
    schema: {
      ...builtins.log_error_v1,
      inputs: [
        ...builtins.log_error_v1.inputs,
        { id: "text", label: "Text", signal: "string" },
      ],
    },
    execute: () => {
      throw Error("handler must be skipped");
    },
  };
  const r = createRuntime({ handler_v1: handler });
  const doc = graph(
    {
      bad: ["raise_error", { message: "unhandled" }, { onError: true }],
      input: text("yes"),
      gate: "if_else",
      handler: "handler",
    },
    [
      "input.result gate.value",
      "gate.false handler.text",
      "bad.onError handler.error",
    ],
  );
  await assert.rejects(r.run(doc), /unhandled/);
});

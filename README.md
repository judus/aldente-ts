# AlDente TypeScript runtime

Use `@maduser/aldente-ts` from a browser worker or Node 24. The runtime accepts a format 1 workflow, validates and expands it with the shared graph package, binds named inputs and runs the graph. A call owns its own caches, errors, iteration frames and execution limits.

```ts
import { createRuntime } from "@maduser/aldente-ts";

const runtime = createRuntime();
const outputs = await runtime.run(workflow, async (event) => {
  if (event.kind === "review") await waitForApproval(event.id);
  if (event.kind === "file") offerDownload(event.path, event.data);
});
```

The host supplies the approval and download functions. Await the review promise to suspend execution before downstream nodes. Studio cancels by terminating the worker. The optional third argument to `run` binds public workflow inputs and parameters. The returned object contains explicitly published outputs. The observer receives previews, files, review requests, text outputs, log entries and custom displays. An omitted observer ignores events.

## Development

Use Node 24. Run `npm ci` and `npm run check`. The shared graph and composition modules come from [aldente-app](https://github.com/judus/aldente-app).

## Contracts

[The standard catalog](src/catalog.ts) is a checked-in snapshot of the 30 portable AlDente PHP schemas. Regenerate it with `npm run catalog` from this repository. The generator needs the sibling PHP package, Composer dependencies and GD. Run `npm run check:php` after building to compare all contracts against the PHP registry. A browser build requires no PHP installation.

[Node handlers](src/nodes/index.ts) operate on validated inputs. Use `createRuntime({my_node_v1: {schema, execute}}, {MyType: guard})` to register a trusted node and a validator for its custom signal. Read controls and sockets from the same context. Return named outputs, with exactly one active port per conditional group. The runtime validates outputs before downstream execution. Type guards, handlers and observers are application code. A workflow document only selects registered nodes.

[The planner](src/plan.ts) orders dependencies, hoists external inputs into their loop’s parent scope, checks Return ownership and schedules break and continue dependencies first. Inactive cables suppress the connected default. Merge requires exactly one active input. Coalesce uses route order. A connected error must reach an active handler.

## Browser behavior

- Save nodes prepare downloads. The path is a logical result name. The browser chooses the destination and collision behavior. Sidecars contain the workflow and run inputs. PNG embedding uses the AlDente workflow text chunk.
- PDF and PNG sockets carry binary objects. JSON Decode represents explicit nulls as part of a JSON document. Use JSON Extract with an empty pointer to read an entire list item as text. JavaScript numbers have different precision from PHP integers. Quote large integer identifiers.
- The engine limits iterations to 10,000 and node executions to 100,000. The demo worker limits active execution to 15 seconds, excluding review time, and limits output events and payloads.
- Database Query and AI Request require the private host. PHP classes, filesystem paths, account credentials and Laravel services stay on that host.

## License

[MIT](LICENSE) © 2026 Julien Duseyau

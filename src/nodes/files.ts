import { need } from "@maduser/aldente-app/graph";
import { crc32 } from "@maduser/aldente-app/graph";
import { PdfDocument, PngImage, type ExecutionContext } from "../context.js";
const utf8 = new TextEncoder();
export function filename(pattern: string, extension: string, now = new Date()) {
  const uuid = crypto.randomUUID(),
    pad = (n: number) => String(n).padStart(2, "0");
  const tokens: Record<string, string> = {
    YYYY: String(now.getFullYear()),
    DD: pad(now.getDate()),
    MM: pad(now.getMonth() + 1),
    HH: pad(now.getHours()),
    mm: pad(now.getMinutes()),
    ss: pad(now.getSeconds()),
  };
  const path = pattern.replace(/<([^<>]+)>/g, (_, key: string) => {
    if (key === "UUID") return uuid;
    if (!/^(?:YYYY|MM|DD|HH|mm|ss|[-_. ])+$/.test(key))
      throw Error("Unknown filename token");
    return key.replace(/YYYY|MM|DD|HH|mm|ss/g, (k) =>
      need(tokens[k], "Missing runtime binding"),
    );
  });
  if (
    utf8.encode(path).length > 640 ||
    !path.toLowerCase().endsWith("." + extension) ||
    path
      .split("/")
      .some(
        (p) =>
          !/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*$/u.test(p) ||
          /[. ]$/.test(p) ||
          utf8.encode(p).length > 180,
      )
  )
    throw Error("Use a relative filename ending with ." + extension);
  return path;
}
function embed(bytes: Uint8Array, workflow: string) {
  const ascii = workflow.replace(
    /[^\x20-\x7e]/g,
    (s) => "\\u" + s.charCodeAt(0).toString(16).padStart(4, "0"),
  );
  const payload = utf8.encode("tEXtaldente.workflow\0" + ascii);
  const chunk = new Uint8Array(payload.length + 8),
    view = new DataView(chunk.buffer);
  view.setUint32(0, payload.length - 4);
  chunk.set(payload, 4);
  view.setUint32(chunk.length - 4, crc32(payload));
  return [bytes.slice(0, -12), chunk, bytes.slice(-12)];
}
export function save(extension: "pdf" | "txt" | "png") {
  return async (c: ExecutionContext) => {
    const path = filename(c.getString("filename"), extension);
    const mode = c.getString("workflow");
    const snapshot = JSON.stringify({ ...c.workflow, runInputs: c.inputs });
    let data: Blob;
    if (extension === "txt")
      data = new Blob([c.getString("text")], { type: "text/plain" });
    else if (extension === "pdf")
      data = new Blob([c.getObject("pdf", PdfDocument).bytes.slice()], {
        type: "application/pdf",
      });
    else {
      const bytes = c.getObject("image", PngImage).bytes;
      data = new Blob(
        mode === "embedded" ? embed(bytes, snapshot) : [bytes.slice()],
        { type: "image/png" },
      );
    }
    await c.emit({
      kind: "file",
      id: c.id,
      path,
      data,
      ...(mode === "sidecar" ? { sidecar: snapshot } : {}),
    });
    return { path };
  };
}

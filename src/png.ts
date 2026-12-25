import { crc32 } from "@maduser/aldente-app/graph";
const keyword = new TextEncoder().encode("aldente.workflow\0");
// Never carry a previous run's recovery snapshot into a new file or graph.
export class PngImage {
  readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    if (![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => v === bytes[i]))
      throw Error("Invalid PNG signature");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const result = bytes.slice();
    let cursor = 8,
      payload = false;
    for (
      let i = 8, count = 0;
      i + 12 <= bytes.length && count < 9999;
      count++
    ) {
      const n = view.getUint32(i),
        kind = view.getUint32(i + 4),
        end = i + 8 + n;
      if (
        end + 4 > bytes.length ||
        view.getUint32(end) !== crc32(bytes.subarray(i + 4, end))
      )
        throw Error("Damaged PNG chunk");
      if (i === 8 && (kind !== 0x49484452 || n !== 13))
        throw Error("Missing PNG header");
      if (kind === 0x49444154) payload = true;
      if (
        kind !== 0x74455874 ||
        n < keyword.length ||
        !keyword.every((v, j) => bytes[i + 8 + j] === v)
      ) {
        result.set(bytes.subarray(i, end + 4), cursor);
        cursor += 12 + n;
      }
      i = end + 4;
      if (kind === 0x49454e44 && n === 0 && i === bytes.length && payload) {
        this.bytes = result.subarray(0, cursor);
        return;
      }
    }
    throw Error("Incomplete PNG");
  }
}

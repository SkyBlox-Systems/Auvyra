/**
 * Reads PHP's serialize() format, which WordPress uses for plugin settings in its export files, such
 * as the Radio Station plugin's show times. Only plain values and arrays: objects are refused, as is
 * anything malformed, by returning null.
 */
export type PhpValue = string | number | boolean | null | PhpValue[] | { [key: string]: PhpValue };

export function unserializePhp(input: string): PhpValue | null {
  // Lengths in the format count bytes, not characters.
  const bytes = Buffer.from(input, "utf8");
  let at = 0;

  const readUntil = (stop: string): string => {
    const end = bytes.indexOf(stop, at);
    if (end < 0) throw new Error("unterminated");
    const text = bytes.subarray(at, end).toString("utf8");
    at = end + stop.length;
    return text;
  };
  const expect = (text: string) => {
    if (bytes.subarray(at, at + text.length).toString("utf8") !== text) throw new Error("malformed");
    at += text.length;
  };

  const value = (depth: number): PhpValue => {
    if (depth > 20) throw new Error("too deep");
    const type = String.fromCharCode(bytes[at]!);
    at += 1;
    if (type === "N") {
      expect(";");
      return null;
    }
    expect(":");
    if (type === "b") return readUntil(";") === "1";
    if (type === "i") return Number.parseInt(readUntil(";"), 10);
    if (type === "d") return Number.parseFloat(readUntil(";"));
    if (type === "s") {
      const length = Number.parseInt(readUntil(":"), 10);
      expect('"');
      const text = bytes.subarray(at, at + length).toString("utf8");
      at += length;
      expect('";');
      return text;
    }
    if (type === "a") {
      const count = Number.parseInt(readUntil(":"), 10);
      expect("{");
      const entries: [string, PhpValue][] = [];
      for (let index = 0; index < count; index += 1) {
        const key = value(depth + 1);
        entries.push([String(key), value(depth + 1)]);
      }
      expect("}");
      // A PHP list (keys 0, 1, 2...) becomes an array.
      return entries.every(([key], index) => key === String(index)) ? entries.map(([, item]) => item) : Object.fromEntries(entries);
    }
    throw new Error(`unsupported type ${type}`);
  };

  try {
    const result = value(0);
    return at === bytes.length ? result : null;
  } catch {
    return null;
  }
}

export type PlutusData =
  | { kind: "int"; value: bigint }
  | { kind: "bytes"; hex: string }
  | { kind: "list"; items: PlutusData[] }
  | { kind: "map"; entries: Array<{ key: PlutusData; value: PlutusData }> }
  | { kind: "constr"; index: number; fields: PlutusData[] };

class CborCursor {
  readonly bytes: Uint8Array;
  offset = 0;

  constructor(hex: string) {
    const clean = hex.trim().toLowerCase();
    if (!/^[0-9a-f]*$/.test(clean) || clean.length % 2 !== 0) {
      throw new Error("Invalid CBOR hex string");
    }
    this.bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < this.bytes.length; i++) {
      this.bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
  }

  peekByte(): number {
    if (this.offset >= this.bytes.length) {
      throw new Error("Unexpected end of CBOR input");
    }
    return this.bytes[this.offset]!;
  }

  readByte(): number {
    const b = this.peekByte();
    this.offset += 1;
    return b;
  }

  readBytes(length: number): Uint8Array {
    if (this.offset + length > this.bytes.length) {
      throw new Error("Unexpected end of CBOR byte slice");
    }
    const slice = this.bytes.slice(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  readUintBigInt(additional: number): bigint {
    if (additional < 24) return BigInt(additional);
    if (additional === 24) return BigInt(this.readByte());
    if (additional === 25) {
      const b = this.readBytes(2);
      return BigInt((b[0]! << 8) | b[1]!);
    }
    if (additional === 26) {
      const b = this.readBytes(4);
      return (
        (BigInt(b[0]!) << 24n) |
        (BigInt(b[1]!) << 16n) |
        (BigInt(b[2]!) << 8n) |
        BigInt(b[3]!)
      );
    }
    if (additional === 27) {
      const b = this.readBytes(8);
      let acc = 0n;
      for (let i = 0; i < 8; i++) {
        acc = (acc << 8n) | BigInt(b[i]!);
      }
      return acc;
    }
    throw new Error(`Unsupported CBOR additional info: ${additional}`);
  }
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

function readItem(cursor: CborCursor): PlutusData {
  const initial = cursor.readByte();
  const major = initial >> 5;
  const additional = initial & 0x1f;

  // Unsigned / negative integers
  if (major === 0) {
    return { kind: "int", value: cursor.readUintBigInt(additional) };
  }
  if (major === 1) {
    return { kind: "int", value: -1n - cursor.readUintBigInt(additional) };
  }

  // Byte string (major 2), definite or indefinite chunked (or Plutus big-int wrapper)
  if (major === 2) {
    if (additional === 31) {
      let hex = "";
      while (cursor.peekByte() !== 0xff) {
        const chunk = readItem(cursor);
        if (chunk.kind !== "bytes") {
          throw new Error("Expected byte chunk in indefinite byte string");
        }
        hex += chunk.hex;
      }
      cursor.readByte(); // 0xff break
      return { kind: "bytes", hex };
    }
    const len = Number(cursor.readUintBigInt(additional));
    return { kind: "bytes", hex: bytesToHex(cursor.readBytes(len)) };
  }

  // Arrays (major 4)
  if (major === 4) {
    const items: PlutusData[] = [];
    if (additional === 31) {
      while (cursor.peekByte() !== 0xff) {
        items.push(readItem(cursor));
      }
      cursor.readByte();
      return { kind: "list", items };
    }
    const len = Number(cursor.readUintBigInt(additional));
    for (let i = 0; i < len; i++) {
      items.push(readItem(cursor));
    }
    return { kind: "list", items };
  }

  // Maps (major 5)
  if (major === 5) {
    const entries: Array<{ key: PlutusData; value: PlutusData }> = [];
    if (additional === 31) {
      while (cursor.peekByte() !== 0xff) {
        const key = readItem(cursor);
        const value = readItem(cursor);
        entries.push({ key, value });
      }
      cursor.readByte();
      return { kind: "map", entries };
    }
    const len = Number(cursor.readUintBigInt(additional));
    for (let i = 0; i < len; i++) {
      const key = readItem(cursor);
      const value = readItem(cursor);
      entries.push({ key, value });
    }
    return { kind: "map", entries };
  }

  // CBOR Tags (major 6) — Plutus Constr tags & bignums
  if (major === 6) {
    const tag = Number(cursor.readUintBigInt(additional));
    if (tag === 2 || tag === 3) {
      const inner = readItem(cursor);
      if (inner.kind !== "bytes") {
        throw new Error("Expected byte string inside CBOR bignum tag");
      }
      const n = inner.hex ? BigInt("0x" + inner.hex) : 0n;
      return { kind: "int", value: tag === 2 ? n : -1n - n };
    }

    const inner = readItem(cursor);
    if (tag >= 121 && tag <= 127) {
      if (inner.kind !== "list") {
        throw new Error(`Expected list fields inside Constr tag ${tag}`);
      }
      return { kind: "constr", index: tag - 121, fields: inner.items };
    }
    if (tag >= 1280 && tag <= 1400) {
      if (inner.kind !== "list") {
        throw new Error(`Expected list fields inside Constr tag ${tag}`);
      }
      return { kind: "constr", index: tag - 1280 + 7, fields: inner.items };
    }
    if (tag === 102) {
      if (
        inner.kind !== "list" ||
        inner.items.length !== 2 ||
        inner.items[0]!.kind !== "int" ||
        inner.items[1]!.kind !== "list"
      ) {
        throw new Error("Invalid general Plutus Constr tag 102 payload");
      }
      return {
        kind: "constr",
        index: Number(inner.items[0]!.value),
        fields: inner.items[1]!.items,
      };
    }
    return inner;
  }

  throw new Error(`Unsupported CBOR major type ${major}`);
}

export function decodePlutusData(hex: string): PlutusData {
  const cursor = new CborCursor(hex);
  const value = readItem(cursor);
  if (cursor.offset !== cursor.bytes.length) {
    throw new Error("Trailing bytes in CBOR PlutusData payload");
  }
  return value;
}

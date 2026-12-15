// The runtime of a Bun-compiled Linux executable, without the app it carries.
//
// Claude Code's native package is its JavaScript compiled onto Anthropic's own build of Bun, and
// that JavaScript needs the build's native parts (Bun.ant.CellSegmenter draws every frame), which
// public Bun doesn't have. The app sits in the ELF's `.bun` section, at the end of the last
// loadable segment: cutting it off leaves that Bun on its own (about 137 of 373 MB), which runs
// the JavaScript bun-unpacker recovers (scripts/pack-harness.mjs). No ELF library does this
// (objcopy would keep the segment's size), hence the few lines here.
import { readFileSync, writeFileSync } from "node:fs";

/** Writes `binary`'s runtime to `out`, executable. */
export function cutBunRuntime(binary, out) {
  const f = readFileSync(binary);
  if (f.readUInt32BE(0) !== 0x7f454c46 || f[4] !== 2 || f[5] !== 1) throw new Error(`${binary} isn't a 64-bit little-endian ELF`);
  const shoff = Number(f.readBigUInt64LE(0x28));
  const shentsize = f.readUInt16LE(0x3a), shnum = f.readUInt16LE(0x3c), shstrndx = f.readUInt16LE(0x3e);
  const hdr = Buffer.from(f.subarray(shoff, shoff + shnum * shentsize));
  const at = (i, field) => i * shentsize + field;
  const offsetOf = (i) => Number(hdr.readBigUInt64LE(at(i, 0x18)));
  const sizeOf = (i) => Number(hdr.readBigUInt64LE(at(i, 0x20)));
  const names = offsetOf(shstrndx);
  const nameOf = (i) => { const s = names + hdr.readUInt32LE(at(i, 0)); return f.toString("latin1", s, f.indexOf(0, s)); };
  const bun = Array.from({ length: shnum }, (_, i) => i).find((i) => nameOf(i) === ".bun");
  if (bun === undefined) throw new Error(`${binary} carries no .bun section`);
  const start = offsetOf(bun), size = sizeOf(bun);
  const parts = [f.subarray(0, start)];
  let length = start;
  const pad = (n) => { const p = (n - (length % n)) % n; if (p) { parts.push(Buffer.alloc(p)); length += p; } };
  // Sections that lie after .bun in the file and aren't loaded (.symtab, .strtab, .shstrtab) move up.
  for (let i = 0; i < shnum; i++) {
    const type = hdr.readUInt32LE(at(i, 4));
    if (i === bun || type === 8 /* NOBITS */ || offsetOf(i) < start) continue;
    pad(16);
    parts.push(f.subarray(offsetOf(i), offsetOf(i) + sizeOf(i)));
    hdr.writeBigUInt64LE(BigInt(length), at(i, 0x18));
    length += sizeOf(i);
  }
  hdr.writeBigUInt64LE(0n, at(bun, 0x20));
  pad(8);
  const newShoff = length;
  parts.push(hdr);
  const outBuf = Buffer.concat(parts);
  outBuf.writeBigUInt64LE(BigInt(newShoff), 0x28);
  // The loadable segment that held .bun now ends where it began.
  const phoff = Number(outBuf.readBigUInt64LE(0x20)), phentsize = outBuf.readUInt16LE(0x36), phnum = outBuf.readUInt16LE(0x38);
  let cut = false;
  for (let i = 0; i < phnum; i++) {
    const p = phoff + i * phentsize;
    if (outBuf.readUInt32LE(p) !== 1 /* PT_LOAD */) continue;
    const off = Number(outBuf.readBigUInt64LE(p + 8)), filesz = Number(outBuf.readBigUInt64LE(p + 0x20)), memsz = Number(outBuf.readBigUInt64LE(p + 0x28));
    if (start < off || start >= off + filesz) continue;
    const drop = off + filesz - start;
    if (drop > size + 65536) throw new Error(`${binary}: .bun isn't at the end of its segment`);
    outBuf.writeBigUInt64LE(BigInt(filesz - drop), p + 0x20);
    outBuf.writeBigUInt64LE(BigInt(memsz - drop), p + 0x28);
    cut = true;
  }
  if (!cut) throw new Error(`${binary}: no loadable segment holds .bun`);
  writeFileSync(out, outBuf, { mode: 0o755 });
}

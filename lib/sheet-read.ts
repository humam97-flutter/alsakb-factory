// قراءة ملف Excel (.xlsx) أو CSV بالمتصفح بدون مكتبات خارجية
// ملف xlsx هو ملف zip بداخله XML: نفك الضغط بـ DecompressionStream ونقرا الورقة والنصوص المشتركة

type Entry = { name: string; method: number; size: number; offset: number };

function zipEntries(buf: Uint8Array): Entry[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // نهاية الدليل المركزي (EOCD)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("الملف مو Excel صالح (xlsx).");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: Entry[] = [];
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nl));
    // بداية البيانات: بعد ترويسة الملف المحلية
    const lnl = dv.getUint16(local + 26, true), lel = dv.getUint16(local + 28, true);
    out.push({ name, method, size, offset: local + 30 + lnl + lel });
    p += 46 + nl + el + cl;
  }
  return out;
}

async function readEntry(buf: Uint8Array, e: Entry): Promise<string> {
  const data = buf.subarray(e.offset, e.offset + e.size);
  if (e.method === 0) return new TextDecoder().decode(data);
  if (e.method !== 8) throw new Error("طريقة ضغط غير مدعومة بالملف.");
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data.slice()]).stream().pipeThrough(ds);
  return await new Response(stream).text();
}

const colIndex = (ref: string) => {
  const m = /^([A-Z]+)/.exec(ref);
  if (!m) return 0;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

// يحول رقم تاريخ Excel (أيام من 1899-12-30) لنص YYYY-MM-DD
export function excelDate(v: string) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 20000 || n > 80000) return v;
  return new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10);
}

export type Sheet = { name: string; rows: string[][] };

export async function readXlsx(file: File): Promise<Sheet[]> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const entries = zipEntries(buf);
  const get = async (name: string) => {
    const e = entries.find((x) => x.name === name);
    return e ? await readEntry(buf, e) : null;
  };
  const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");
  const ss: string[] = [];
  const sst = await get("xl/sharedStrings.xml");
  if (sst) for (const si of Array.from(xml(sst).getElementsByTagName("si"))) ss.push(Array.from(si.getElementsByTagName("t")).map((t) => t.textContent ?? "").join(""));
  // أسماء الأوراق وملفاتها
  const wb = await get("xl/workbook.xml");
  const rels = await get("xl/_rels/workbook.xml.rels");
  const relMap = new Map<string, string>();
  if (rels) for (const r of Array.from(xml(rels).getElementsByTagName("Relationship"))) relMap.set(r.getAttribute("Id") ?? "", r.getAttribute("Target") ?? "");
  const sheets: { name: string; path: string }[] = [];
  if (wb)
    for (const s of Array.from(xml(wb).getElementsByTagName("sheet"))) {
      const rid = s.getAttribute("r:id") ?? s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? "";
      const t = relMap.get(rid);
      if (t) sheets.push({ name: s.getAttribute("name") ?? "", path: t.startsWith("/") ? t.slice(1) : `xl/${t.replace(/^\.\//, "")}` });
    }
  if (!sheets.length) for (const e of entries) if (/^xl\/worksheets\/sheet\d+\.xml$/.test(e.name)) sheets.push({ name: e.name.replace(/.*\//, "").replace(".xml", ""), path: e.name });
  const out: Sheet[] = [];
  for (const sh of sheets) {
    const txt = await get(sh.path);
    if (!txt) continue;
    const rows: string[][] = [];
    for (const row of Array.from(xml(txt).getElementsByTagName("row"))) {
      const r: string[] = [];
      for (const c of Array.from(row.getElementsByTagName("c"))) {
        const i = colIndex(c.getAttribute("r") ?? "");
        const t = c.getAttribute("t");
        let v = "";
        if (t === "inlineStr") v = Array.from(c.getElementsByTagName("t")).map((x) => x.textContent ?? "").join("");
        else {
          const vv = c.getElementsByTagName("v")[0]?.textContent ?? "";
          v = t === "s" ? ss[Number(vv)] ?? "" : t === "b" ? (vv === "1" ? "نعم" : "لا") : vv;
        }
        r[i] = v.trim();
      }
      const ri = Number(row.getAttribute("r") ?? rows.length + 1) - 1;
      rows[ri] = Array.from(r, (x) => x ?? "");
    }
    out.push({ name: sh.name, rows: Array.from(rows, (x) => x ?? []) });
  }
  return out;
}

// CSV: فاصلة أو فاصلة منقوطة أو تاب، ويا علامات التنصيص
export function readCsv(text: string): string[][] {
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t", "،"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows;
}

export async function readSheets(file: File): Promise<Sheet[]> {
  if (/\.(csv|txt)$/i.test(file.name)) return [{ name: file.name, rows: readCsv(await file.text()) }];
  if (/\.xls$/i.test(file.name)) throw new Error("صيغة xls القديمة ما تنقرى. افتح الملف بـ Excel واحفظه بصيغة xlsx.");
  return readXlsx(file);
}

/** RFC-style CSV. Quoted commas and doubled quotes are data. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\"") {
        if (text[i + 1] === "\"") { cell += "\""; i += 1; }
        else quoted = false;
      } else cell += c;
    } else if (c === "\"") quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
  const header = rows[0];
  if (!header) return [];
  const records: Record<string, string>[] = [];
  for (const values of rows.slice(1)) {
    if (values.every(value => value.length === 0)) continue;
    const record: Record<string, string> = {};
    for (let i = 0; i < header.length; i++) record[header[i]] = values[i] ?? "";
    records.push(record);
  }
  return records;
}

export function finite(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

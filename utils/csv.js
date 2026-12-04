function safeCell(value) {
  let text = value == null ? "" : String(value);
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Serializes database rows as UTF-8 CSV and neutralizes spreadsheet formulas.
 * @param {Array<Record<string, unknown>>} rows
 * @param {Array<{key: string, header: string}>} columns
 * @returns {string}
 */
export function serializeCsv(rows, columns) {
  const header = columns.map((column) => safeCell(column.header)).join(",");
  const body = rows.map((row) =>
    columns.map((column) => safeCell(row[column.key])).join(",")
  );
  return `\uFEFF${[header, ...body].join("\r\n")}`;
}

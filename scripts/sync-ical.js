const fs = require("fs");
const path = require("path");

const SOURCE_CONFIG = path.resolve(process.env.AIRBNB_ICAL_SOURCES_PATH || "/imports/sources.private.json");
const OUTPUT_JSON = path.resolve(process.env.AIRBNB_CALENDAR_OUTPUT_PATH || "/imports/reservas-airbnb-ical.json");
const OUTPUT_CSV = path.resolve(process.env.AIRBNB_CALENDAR_CSV_OUTPUT_PATH || "/imports/reservas-airbnb-ical.csv");

function unfoldLines(text) {
  const lines = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && lines.length) lines[lines.length - 1] += line.slice(1);
    else if (line.trim()) lines.push(line);
  }
  return lines;
}

function icsValue(lines, name) {
  const line = lines.find((item) => item.startsWith(name));
  if (!line) return "";
  const separator = line.indexOf(":");
  return separator >= 0 ? line.slice(separator + 1) : "";
}

function parseDate(value) {
  const match = String(value || "").match(/^(\d{4})(\d{2})(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : "";
}

function daysBetween(start, end) {
  return Math.max(0, Math.round((new Date(`${end}T00:00:00`) - new Date(`${start}T00:00:00`)) / 86400000));
}

function matchValue(text, pattern) {
  return String(text || "").match(pattern)?.[1] || "";
}

function parseEvents(text, source, syncedAt) {
  if (!String(text).includes("BEGIN:VCALENDAR")) throw new Error(`${source.apartment}: resposta nao parece ser um calendario ICS.`);
  const records = [];
  let event = null;
  for (const line of unfoldLines(text)) {
    if (line === "BEGIN:VEVENT") {
      event = [];
      continue;
    }
    if (line === "END:VEVENT" && event) {
      const summary = icsValue(event, "SUMMARY");
      const description = icsValue(event, "DESCRIPTION");
      const checkIn = parseDate(icsValue(event, "DTSTART"));
      const checkOut = parseDate(icsValue(event, "DTEND"));
      const status = summary === "Reserved"
        ? "Reservada"
        : (/Not available/i.test(summary) ? "Bloqueada" : "A revisar");
      records.push({
        Reserva: `${source.apartment} - ${checkIn} - ${summary}`,
        Apartamento: source.apartment,
        ListingId: source.listingId || "",
        Fonte: "Airbnb iCal",
        UID: icsValue(event, "UID"),
        CodigoReserva: matchValue(description, /\/details\/([A-Z0-9]+)/),
        CheckIn: checkIn,
        CheckOut: checkOut,
        Noites: daysBetween(checkIn, checkOut),
        Status: status,
        TituloEvento: summary,
        TelefoneFinal4: matchValue(description, /Phone Number \(Last 4 Digits\):\s*(\d+)/),
        ArquivoIcs: source.file || "",
        UltimaSincronizacao: syncedAt,
        Observacoes: "",
      });
      event = null;
      continue;
    }
    if (event) event.push(line);
  }
  return records;
}

function csvCell(value) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function writeAtomic(filePath, body) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryPath, body, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temporaryPath, filePath);
}

async function syncCalendar() {
  const sources = JSON.parse(fs.readFileSync(SOURCE_CONFIG, "utf8"));
  if (!Array.isArray(sources) || !sources.length) throw new Error("Nenhuma fonte iCal configurada.");
  const syncedAt = new Date().toISOString();
  const records = [];

  for (const source of sources) {
    if (!source.url || !source.apartment) throw new Error("Fonte iCal incompleta.");
    const response = await fetch(source.url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Falha ao baixar ${source.apartment}: HTTP ${response.status}`);
    const sourceRecords = parseEvents(await response.text(), source, syncedAt);
    if (!sourceRecords.length) throw new Error(`${source.apartment}: nenhum evento valido recebido; sincronizacao abortada.`);
    records.push(...sourceRecords);
  }

  writeAtomic(OUTPUT_JSON, `${JSON.stringify(records, null, 2)}\n`);
  const headers = Object.keys(records[0] || {
    Reserva: "", Apartamento: "", ListingId: "", Fonte: "", UID: "", CodigoReserva: "",
    CheckIn: "", CheckOut: "", Noites: "", Status: "", TituloEvento: "", TelefoneFinal4: "",
    ArquivoIcs: "", UltimaSincronizacao: "", Observacoes: "",
  });
  const csv = [headers, ...records.map((record) => headers.map((header) => record[header]))]
    .map((row) => row.map(csvCell).join(","))
    .join("\n");
  writeAtomic(OUTPUT_CSV, `${csv}\n`);
  console.log(`iCal sincronizado: ${records.length} evento(s) em ${syncedAt}`);
}

syncCalendar().catch((error) => {
  console.error(error.message);
  process.exit(1);
});

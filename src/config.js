const path = require("path");

const APP_VERSION = 6;
const APP_DIR = path.resolve(__dirname, "..");
const ROOT_DIR = path.resolve(APP_DIR, "..", "..", "..");
const PUBLIC_DIR = path.join(APP_DIR, "public");
const DATA_DIR = process.env.AIRBNB_DATA_DIR
  ? path.resolve(process.env.AIRBNB_DATA_DIR)
  : path.join(APP_DIR, "data");
const DB_PATH = path.join(DATA_DIR, "airbnb-control-state.json");
const MAX_BODY_BYTES = 1024 * 1024;
const ALLOW_RESET_SEED = process.env.ALLOW_RESET_SEED === "true";
const OPERATION_TIME_ZONE = process.env.TZ || "America/Sao_Paulo";

const SOURCE_PATHS = {
  calendar: process.env.AIRBNB_CALENDAR_PATH || path.join(ROOT_DIR, "data", "airbnb", "reservas-airbnb-ical.json"),
  calendarOverrides: process.env.AIRBNB_CALENDAR_OVERRIDES_PATH || path.join(ROOT_DIR, "data", "airbnb", "calendar-overrides.json"),
  financeCsv: process.env.AIRBNB_FINANCE_CSV_PATH || path.join(ROOT_DIR, "data", "airbnb", "processed", "airbnb_finance_reservas.csv"),
  financeSummary: process.env.AIRBNB_FINANCE_SUMMARY_PATH || path.join(ROOT_DIR, "data", "airbnb", "processed", "airbnb_finance_summary.json"),
  verifiedReport: process.env.AIRBNB_VERIFIED_REPORT_PATH || path.join(DATA_DIR, "verified-report-abril-maio-2026.json"),
};

const DEFAULT_SETTINGS = {
  baseNightly: 334,
  checkIn: "13:00",
  checkOut: "10:00",
  apartments: 4,
  feeMode: "single",
  singleHostFeeRate: 0.1693,
  splitHostFeeRate: 0.04,
  splitGuestFeeRate: 0.1607,
  adminFeeRate: 0.08,
  targetOwnerNet: 100,
  costs: {
    cleaningPerTurnover: 60,
    laundryPerTurnover: 35,
    condoMonthlyPerApartment: 0,
    internetMonthlyBuilding: 100,
    iptuMonthlyPerApartment: 40,
    energyPerNight: 15,
    waterPerNight: 5,
  },
};

const APARTMENT_SEED = [
  ["apt-01", "Apto 01", "1664497020679060279"],
  ["apt-02", "Apto 02", "1669788100557566767"],
  ["apt-03", "Apto 03", "1669790855040252006"],
  ["apt-04", "Apto 04", "1669793968042130159"],
].map(([id, name, listingId]) => ({
  id,
  name,
  listingId,
  status: "ativo",
  capacity: 2,
  baseNightly: DEFAULT_SETTINGS.baseNightly,
  checkIn: DEFAULT_SETTINGS.checkIn,
  checkOut: DEFAULT_SETTINGS.checkOut,
  notes: "Unidade operacional Airbnb. Conferir particularidades reais antes de publicar regras ao hospede.",
}));

const STATUS_LABELS = {
  draft: "Rascunho",
  pending: "Pendente",
  confirmed: "Confirmada",
  in_house: "Em hospedagem",
  completed: "Concluida",
  blocked: "Bloqueada",
  cancelled: "Cancelada",
  no_show: "No show",
};

const TAG_DEFINITIONS = {
  hospedagem_externa: { label: "Hospedagem externa", type: "warning" },
  relatorio_validado: { label: "Relatorio validado", type: "success" },
  ical_pendente: { label: "iCal pendente", type: "warning" },
  valor_pendente: { label: "Valor pendente", type: "danger" },
  pago: { label: "Pago/quitado", type: "success" },
  hospede_recorrente: { label: "Hospede recorrente", type: "info" },
  bom_hospede: { label: "Bom hospede", type: "success" },
  atencao: { label: "Atencao", type: "danger" },
  silencioso: { label: "Silencioso", type: "info" },
  preferencial: { label: "Preferencial", type: "success" },
  revisar: { label: "Revisar", type: "warning" },
  bloqueio_airbnb: { label: "Bloqueio Airbnb", type: "danger" },
};

module.exports = {
  APP_VERSION,
  APP_DIR,
  ROOT_DIR,
  PUBLIC_DIR,
  DATA_DIR,
  DB_PATH,
  MAX_BODY_BYTES,
  ALLOW_RESET_SEED,
  OPERATION_TIME_ZONE,
  SOURCE_PATHS,
  DEFAULT_SETTINGS,
  APARTMENT_SEED,
  STATUS_LABELS,
  TAG_DEFINITIONS,
};

const fs = require("fs");
const crypto = require("crypto");
const {
  SOURCE_PATHS,
  APP_VERSION,
  DEFAULT_SETTINGS,
  APARTMENT_SEED,
  STATUS_LABELS,
  TAG_DEFINITIONS,
} = require("../config");
const { readJson, parseCsv, numberFromCsv } = require("../lib/files");
const { daysBetween, todayIso, overlaps } = require("../domain/dates");
const { calculateStay, roundMoney } = require("../domain/pricing");
const { loadStateFile, saveStateFile } = require("../repositories/state-repository");

function uniqueTags(tags) {
  return Array.from(new Set((Array.isArray(tags) ? tags : []).filter(Boolean)));
}

function reservationIdFromCode(code, fallback) {
  return `res-${crypto.createHash("sha1").update(code || fallback).digest("hex").slice(0, 10)}`;
}

function normalizeApartmentName(value) {
  const match = String(value || "").match(/0?([1-4])$/);
  return match ? `Apto 0${match[1]}` : String(value || "Apto 01");
}

function apartmentIdFromName(name) {
  const normalized = normalizeApartmentName(name);
  const found = APARTMENT_SEED.find((apt) => apt.name === normalized);
  return found ? found.id : null;
}

function readFinanceRows() {
  if (!fs.existsSync(SOURCE_PATHS.financeCsv)) return [];
  const rows = parseCsv(fs.readFileSync(SOURCE_PATHS.financeCsv, "utf8"));
  return rows.slice(1).map((row) => ({
    launch: row[0],
    type: row[1],
    apartment: normalizeApartmentName(row[2]),
    listing: row[3],
    code: row[4],
    date: row[6],
    reservedAt: row[7],
    checkIn: row[8],
    checkOut: row[9],
    nights: Number(row[11] || 0),
    guest: row[12],
    gross: numberFromCsv(row[14]),
    value: numberFromCsv(row[15]),
    airbnbFee: numberFromCsv(row[17]),
    netReceived: numberFromCsv(row[20]),
    source: row[24],
  }));
}

function readVerifiedReport() {
  return readJson(SOURCE_PATHS.verifiedReport, { summary: {}, reservations: [], directStays: [] });
}

function loadCanonicalCalendarEvents() {
  const calendar = readJson(SOURCE_PATHS.calendar, []);
  const overrides = readJson(SOURCE_PATHS.calendarOverrides, {});
  const labelMap = overrides.apartment_label_map || {};
  const eventOverrides = overrides.event_overrides || [];

  return calendar.flatMap((event) => {
    const remapped = {
      ...event,
      ApartamentoOriginal: event.Apartamento,
      Apartamento: labelMap[event.Apartamento] || event.Apartamento,
    };

    for (const override of eventOverrides) {
      const match = override.match || {};
      const matches = Object.entries(match).every(([key, value]) => event[key] === value || remapped[key] === value);
      if (!matches) continue;
      if (override.action === "exclude") return [];
      return [{ ...remapped, ...(override.set || {}) }];
    }

    return [remapped];
  });
}

function statusFromCalendar(event) {
  if (event.Status === "Bloqueada") return "blocked";
  const today = todayIso();
  if (event.Status === "Hospedagem externa") {
    if (event.CheckOut <= today) return "completed";
    if (event.CheckIn <= today && event.CheckOut > today) return "in_house";
    return "confirmed";
  }
  if (event.CheckOut <= today) return "completed";
  if (event.CheckIn <= today && event.CheckOut > today) return "in_house";
  return "confirmed";
}

function tagsFromCalendar(event) {
  const tags = [];
  if (event.Status === "Hospedagem externa") tags.push("hospedagem_externa");
  if (event.Status === "Bloqueada") tags.push("bloqueio_airbnb");
  if (event.Fonte === "Airbnb iCal") tags.push("ical_pendente");
  return uniqueTags(tags);
}

function createVerifiedReservation(row, calendarByCode) {
  const calendar = row.code ? calendarByCode.get(row.code) : null;
  const nights = Number(row.nights || daysBetween(row.checkIn, row.checkOut));
  const payout = Number(row.payout || 0);
  const channel = row.tags?.includes("hospedagem_externa") ? "direto" : "airbnb";
  const estimated = calculateStay({
    nights,
    nightlyPrice: nights ? payout / nights : DEFAULT_SETTINGS.baseNightly,
    feeMode: channel === "direto" ? "direct" : DEFAULT_SETTINGS.feeMode,
  }, DEFAULT_SETTINGS);
  return {
    id: reservationIdFromCode(row.code, `${row.apartmentId}-${row.checkIn}-${row.guestName}`),
    apartmentId: row.apartmentId,
    code: row.code || "",
    guestName: row.guestName || "Hospede",
    channel,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    checkInTime: DEFAULT_SETTINGS.checkIn,
    checkOutTime: DEFAULT_SETTINGS.checkOut,
    nights,
    status: row.status || "completed",
    statusLabel: STATUS_LABELS[row.status] || row.status || "Concluida",
    nightlyPrice: nights ? roundMoney(payout / nights) : DEFAULT_SETTINGS.baseNightly,
    discountRate: 0,
    gross: payout,
    payout,
    airbnbFee: 0,
    ownerNet: estimated.ownerNet,
    phoneHint: row.phoneHint || calendar?.TelefoneFinal4 || "",
    source: row.tags?.includes("ical_pendente") ? "Relatorio validado + iCal pendente" : "Relatorio financeiro validado",
    amountSource: payout > 0 ? "relatorio_validado" : "valor_pendente",
    reconciliationStatus: payout > 0 ? "conciliada" : "pendente_csv",
    tags: uniqueTags(row.tags),
    notes: row.notes || "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function isRevenueReservation(reservation) {
  return ["pending", "confirmed", "in_house", "completed"].includes(reservation.status);
}

function isManualReservation(reservation) {
  return reservation.source === "Cadastro manual Gabriel OS" || reservation.amountSource === "cadastro_manual";
}

function isDirectReservation(reservation) {
  return reservation.channel === "direto" || reservation.tags?.includes("hospedagem_externa");
}

function refreshReservationFinancials(reservation, settings) {
  if (!isManualReservation(reservation)) return reservation;
  const financial = calculateStay({
    nights: reservation.nights || daysBetween(reservation.checkIn, reservation.checkOut),
    nightlyPrice: reservation.nightlyPrice || settings.baseNightly,
    discountRate: reservation.discountRate || 0,
    feeMode: isDirectReservation(reservation) ? "direct" : settings.feeMode,
  }, settings);
  return {
    ...reservation,
    gross: financial.bookingSubtotal,
    payout: financial.airbnbPayout,
    airbnbFee: financial.airbnbHostFee,
    ownerNet: financial.ownerNet,
    updatedAt: new Date().toISOString(),
  };
}

function recalculateManualReservations(state) {
  state.reservations = state.reservations.map((reservation) => refreshReservationFinancials(reservation, state.settings));
}

function buildLiveFinancialSummary(state, validReservations) {
  const reportSummary = state.financialReport?.summary || {};
  const additionalManualReservations = validReservations.filter((reservation) => isManualReservation(reservation));
  const manualReservations = additionalManualReservations.length;
  const manualNights = additionalManualReservations.reduce((sum, reservation) => sum + Number(reservation.nights || 0), 0);
  const manualRevenue = roundMoney(additionalManualReservations.reduce((sum, reservation) => sum + Number(reservation.payout || 0), 0));
  const manualGross = roundMoney(additionalManualReservations.reduce((sum, reservation) => sum + Number(reservation.gross || 0), 0));
  const manualOwnerNet = roundMoney(additionalManualReservations.reduce((sum, reservation) => sum + Number(reservation.ownerNet || 0), 0));
  const directManualRevenue = roundMoney(additionalManualReservations
    .filter((reservation) => isDirectReservation(reservation))
    .reduce((sum, reservation) => sum + Number(reservation.payout || 0), 0));
  const baselineReservations = Number(reportSummary.visibleReservations || 0);
  const baselineNights = Number(reportSummary.visibleNights || 0);
  const baselineRevenue = Number(reportSummary.totalRevenue || 0);
  const baselineGrossProfit = Number(reportSummary.grossOperatingProfit || 0);
  const baselineDirect = Number(reportSummary.directReceived || 0);
  const baselineAirbnb = Number(reportSummary.airbnbReservationsValue || 0);

  return {
    source: "integrated_state",
    baselineSource: state.financialReport?.source || "Relatorio validado",
    baselineReservations,
    baselineNights,
    baselineRevenue: roundMoney(baselineRevenue),
    baselineGrossProfit: roundMoney(baselineGrossProfit),
    baselineDirect: roundMoney(baselineDirect),
    baselineAirbnb: roundMoney(baselineAirbnb),
    manualReservations,
    manualNights,
    manualRevenue,
    manualGross,
    manualOwnerNet,
    directManualRevenue,
    visibleReservations: baselineReservations + manualReservations,
    visibleNights: baselineNights + manualNights,
    totalRevenue: roundMoney(baselineRevenue + manualRevenue),
    airbnbReservationsValue: roundMoney(baselineAirbnb + manualRevenue - directManualRevenue),
    directReceived: roundMoney(baselineDirect + directManualRevenue),
    grossOperatingProfit: roundMoney(baselineGrossProfit + manualOwnerNet),
    adminFeeRate: Number(state.settings?.adminFeeRate || DEFAULT_SETTINGS.adminFeeRate),
    updatedAt: new Date().toISOString(),
  };
}

function normalizeNumberPatch(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function isIsoDate(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function buildSeedState() {
  const calendar = loadCanonicalCalendarEvents();
  const financeRows = readFinanceRows();
  const financeByCode = new Map(financeRows.filter((row) => row.code).map((row) => [row.code, row]));
  const financeSummary = readJson(SOURCE_PATHS.financeSummary, {});
  const verifiedReport = readVerifiedReport();
  const calendarByCode = new Map(calendar.filter((event) => event.CodigoReserva).map((event) => [event.CodigoReserva, event]));
  const verifiedRows = [...(verifiedReport.reservations || []), ...(verifiedReport.directStays || [])];
  const verifiedCodes = new Set(verifiedRows.filter((row) => row.code).map((row) => row.code));
  const verifiedStayKeys = new Set(verifiedRows.map((row) => `${row.apartmentId}|${row.checkIn}|${row.checkOut}|${row.tags?.includes("hospedagem_externa") ? "external" : "standard"}`));
  const verifiedReservations = verifiedRows.map((row) => createVerifiedReservation(row, calendarByCode));
  const calendarReservations = calendar.filter((event) => {
    const apartmentId = apartmentIdFromName(event.Apartamento);
    if (!apartmentId) return false;
    const code = event.CodigoReserva || "";
    const eventKey = `${apartmentId}|${event.CheckIn}|${event.CheckOut}|${event.Status === "Hospedagem externa" ? "external" : "standard"}`;
    return (!code || !verifiedCodes.has(code)) && !verifiedStayKeys.has(eventKey);
  }).map((event) => {
    const code = event.CodigoReserva || "";
    const finance = financeByCode.get(code);
    const nights = Number(event.Noites || finance?.nights || daysBetween(event.CheckIn, event.CheckOut));
    const estimate = calculateStay({ nights, nightlyPrice: DEFAULT_SETTINGS.baseNightly }, DEFAULT_SETTINGS);
    const status = statusFromCalendar(event);
    const gross = finance?.gross || (status === "blocked" ? 0 : estimate.bookingSubtotal);
    const payout = finance?.netReceived || (status === "blocked" ? 0 : estimate.airbnbPayout);
    return {
      id: reservationIdFromCode(code, event.UID || `${event.Apartamento}-${event.CheckIn}`),
      apartmentId: apartmentIdFromName(event.Apartamento),
      code,
      guestName: finance?.guest || (status === "blocked" ? "Bloqueio Airbnb" : "Hospede Airbnb"),
      channel: event.Status === "Hospedagem externa" ? "direto" : "airbnb",
      checkIn: event.CheckIn,
      checkOut: event.CheckOut,
      checkInTime: DEFAULT_SETTINGS.checkIn,
      checkOutTime: DEFAULT_SETTINGS.checkOut,
      nights,
      status,
      statusLabel: STATUS_LABELS[status],
      nightlyPrice: finance?.gross && nights ? roundMoney(finance.gross / nights) : DEFAULT_SETTINGS.baseNightly,
      discountRate: 0,
      gross,
      payout,
      airbnbFee: finance?.airbnbFee || (status === "blocked" ? 0 : estimate.airbnbHostFee),
      ownerNet: status === "blocked" ? 0 : calculateStay({ nights, nightlyPrice: finance?.gross && nights ? finance.gross / nights : DEFAULT_SETTINGS.baseNightly }, DEFAULT_SETTINGS).ownerNet,
      phoneHint: event.TelefoneFinal4 || "",
      source: event.Fonte || "Airbnb iCal",
      amountSource: finance ? "csv_airbnb" : "estimativa_ical",
      reconciliationStatus: finance ? "conciliada" : (status === "blocked" ? "bloqueio" : "pendente_csv"),
      tags: tagsFromCalendar(event),
      notes: event.Observacoes || "",
      apartmentOriginal: event.ApartamentoOriginal || event.Apartamento,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  });
  const reservations = [...verifiedReservations, ...calendarReservations]
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn) || a.apartmentId.localeCompare(b.apartmentId));

  return {
    version: APP_VERSION,
    generatedAt: new Date().toISOString(),
    settings: DEFAULT_SETTINGS,
    tagDefinitions: TAG_DEFINITIONS,
    financialReport: verifiedReport,
    personas: [
      { id: "manager", name: "Gestor Operacional", focus: "reservas, limpeza, check-ins, conflitos e apoio ao hospede" },
      { id: "owner", name: "Proprietario", focus: "relatorios, resultado financeiro, ocupacao e simulacoes" },
    ],
    apartments: APARTMENT_SEED,
    reservations,
    financeSummary,
    activityLog: [
      {
        at: new Date().toISOString(),
        type: "seed",
        message: "Estado inicial criado a partir de iCal Airbnb, overrides locais e importacoes financeiras manuais.",
      },
    ],
  };
}

function loadState() {
  const existing = loadStateFile();
  if (!existing || Number(existing.version || 0) < 4) {
    const seed = buildSeedState();
    saveStateFile(seed);
    return seed;
  }
  return {
    ...existing,
    version: Math.max(Number(existing.version || 0), APP_VERSION),
    settings: { ...DEFAULT_SETTINGS, ...(existing.settings || {}), costs: { ...DEFAULT_SETTINGS.costs, ...(existing.settings?.costs || {}) } },
    tagDefinitions: { ...TAG_DEFINITIONS, ...(existing.tagDefinitions || {}) },
  };
}

function saveState(state) {
  state.version = APP_VERSION;
  state.updatedAt = new Date().toISOString();
  saveStateFile(state);
}

function validateReservation(state, draft, ignoreId) {
  const errors = [];
  if (!state.apartments.some((apartment) => apartment.id === draft.apartmentId)) errors.push("Apartamento invalido.");
  if (!isIsoDate(draft.checkIn) || !isIsoDate(draft.checkOut)) errors.push("Check-in e check-out devem ser datas validas.");
  if (draft.checkIn && draft.checkOut && draft.checkIn >= draft.checkOut) errors.push("Check-out deve ser depois do check-in.");
  if (!Object.prototype.hasOwnProperty.call(STATUS_LABELS, draft.status)) errors.push("Status invalido.");
  const blockingStatuses = new Set(["pending", "confirmed", "in_house", "blocked"]);
  if (blockingStatuses.has(draft.status)) {
    const conflict = state.reservations.find((reservation) => (
      reservation.id !== ignoreId &&
      reservation.apartmentId === draft.apartmentId &&
      blockingStatuses.has(reservation.status) &&
      overlaps(draft.checkIn, draft.checkOut, reservation.checkIn, reservation.checkOut)
    ));
    if (conflict) errors.push(`Conflito com ${conflict.guestName || conflict.code} (${conflict.checkIn} a ${conflict.checkOut}).`);
  }
  return errors;
}

function enrichState(state) {
  const validReservations = state.reservations.filter((reservation) => isRevenueReservation(reservation));
  const financialLiveSummary = buildLiveFinancialSummary(state, validReservations);
  const occupiedNights = validReservations.reduce((sum, reservation) => sum + Number(reservation.nights || 0), 0);
  const gross = validReservations.reduce((sum, reservation) => sum + Number(reservation.gross || 0), 0);
  const payout = validReservations.reduce((sum, reservation) => sum + Number(reservation.payout || 0), 0);
  const ownerNet = validReservations.reduce((sum, reservation) => sum + Number(reservation.ownerNet || 0), 0);
  return {
    ...state,
    statusLabels: STATUS_LABELS,
    tagDefinitions: state.tagDefinitions || TAG_DEFINITIONS,
    financialLiveSummary,
    metrics: {
      reservations: validReservations.length,
      occupiedNights,
      gross: roundMoney(gross),
      payout: roundMoney(payout),
      ownerNet: roundMoney(ownerNet),
      adr: occupiedNights ? roundMoney(gross / occupiedNights) : 0,
      avgOwnerNet: validReservations.length ? roundMoney(ownerNet / validReservations.length) : 0,
      reportReservations: financialLiveSummary.baselineReservations || validReservations.length,
      reportNights: financialLiveSummary.baselineNights || occupiedNights,
      confirmedNights: state.financialReport?.summary?.confirmedNights || occupiedNights,
      reportAirbnbValue: financialLiveSummary.baselineAirbnb || payout,
      reportTotalRevenue: financialLiveSummary.baselineRevenue || payout,
      reportGrossProfit: financialLiveSummary.baselineGrossProfit || ownerNet,
      liveReservations: financialLiveSummary.visibleReservations || validReservations.length,
      liveNights: financialLiveSummary.visibleNights || occupiedNights,
      liveAirbnbValue: financialLiveSummary.airbnbReservationsValue,
      liveDirectReceived: financialLiveSummary.directReceived,
      liveTotalRevenue: financialLiveSummary.totalRevenue || payout,
      liveGrossProfit: financialLiveSummary.grossOperatingProfit || ownerNet,
      manualReservations: financialLiveSummary.manualReservations,
      manualRevenue: financialLiveSummary.manualRevenue,
      manualOwnerNet: financialLiveSummary.manualOwnerNet,
    },
  };
}

function importCalendar(state) {
  const imported = buildSeedState();
  const importedCalendarReservations = imported.reservations.filter((reservation) => (
    reservation.source === "Airbnb iCal" || reservation.amountSource === "estimativa_ical"
  ));
  const existingCalendarReservations = state.reservations.filter((reservation) => (
    reservation.source === "Airbnb iCal" || reservation.amountSource === "estimativa_ical"
  ));
  if (!importedCalendarReservations.length && existingCalendarReservations.length) {
    const error = new Error("Importacao iCal vazia bloqueada para preservar o calendario atual.");
    error.statusCode = 409;
    throw error;
  }
  const importedIds = new Set(imported.reservations.map((reservation) => reservation.id));
  const manualReservations = state.reservations.filter((reservation) => (
    reservation.source === "Cadastro manual Gabriel OS" && !importedIds.has(reservation.id)
  ));
  const next = {
    ...state,
    apartments: imported.apartments.map((apartment) => {
      const existing = state.apartments.find((item) => item.id === apartment.id);
      return existing ? { ...apartment, ...existing } : apartment;
    }),
    reservations: [...imported.reservations, ...manualReservations],
    financeSummary: state.financeSummary || imported.financeSummary,
    financialReport: imported.financialReport || state.financialReport,
    tagDefinitions: TAG_DEFINITIONS,
    activityLog: [
      {
        at: new Date().toISOString(),
        type: "calendar_imported",
        message: "Calendario local reimportado a partir do arquivo iCal processado; reservas manuais preservadas.",
      },
      ...(state.activityLog || []),
    ],
  };
  saveState(next);
  return next;
}

function updateSettings(state, body) {
  const currentCosts = state.settings?.costs || DEFAULT_SETTINGS.costs;
  const costs = body.costs || {};
  state.settings = {
    ...DEFAULT_SETTINGS,
    ...(state.settings || {}),
    baseNightly: normalizeNumberPatch(body.baseNightly, state.settings?.baseNightly || DEFAULT_SETTINGS.baseNightly),
    feeMode: ["single", "split", "direct"].includes(body.feeMode) ? body.feeMode : (state.settings?.feeMode || DEFAULT_SETTINGS.feeMode),
    adminFeeRate: normalizeNumberPatch(body.adminFeeRate, state.settings?.adminFeeRate || DEFAULT_SETTINGS.adminFeeRate),
    targetOwnerNet: normalizeNumberPatch(body.targetOwnerNet, state.settings?.targetOwnerNet || DEFAULT_SETTINGS.targetOwnerNet),
    costs: {
      ...DEFAULT_SETTINGS.costs,
      ...currentCosts,
      cleaningPerTurnover: normalizeNumberPatch(costs.cleaningPerTurnover, currentCosts.cleaningPerTurnover),
      laundryPerTurnover: normalizeNumberPatch(costs.laundryPerTurnover, currentCosts.laundryPerTurnover),
      condoMonthlyPerApartment: normalizeNumberPatch(costs.condoMonthlyPerApartment, currentCosts.condoMonthlyPerApartment),
      internetMonthlyBuilding: normalizeNumberPatch(costs.internetMonthlyBuilding, currentCosts.internetMonthlyBuilding),
      iptuMonthlyPerApartment: normalizeNumberPatch(costs.iptuMonthlyPerApartment, currentCosts.iptuMonthlyPerApartment),
      energyPerNight: normalizeNumberPatch(costs.energyPerNight, currentCosts.energyPerNight),
      waterPerNight: normalizeNumberPatch(costs.waterPerNight, currentCosts.waterPerNight),
    },
  };
  recalculateManualReservations(state);
  state.activityLog = [
    {
      at: new Date().toISOString(),
      type: "settings_updated",
      message: "Premissas financeiras atualizadas; reservas manuais recalculadas com a nova base de custos.",
    },
    ...(state.activityLog || []),
  ];
  saveState(state);
  return state;
}

function createReservation(state, body) {
  const nights = daysBetween(body.checkIn, body.checkOut);
  const status = body.status || "confirmed";
  const tags = uniqueTags([...(Array.isArray(body.tags) ? body.tags : []), body.initialTag].filter(Boolean));
  const requestedChannel = body.channel || "airbnb";
  const channel = tags.includes("hospedagem_externa") ? "direto" : (["airbnb", "direto"].includes(requestedChannel) ? requestedChannel : "airbnb");
  const financial = calculateStay({
    nights,
    nightlyPrice: Number(body.nightlyPrice || state.settings.baseNightly),
    discountRate: Number(body.discountRate || 0),
    feeMode: channel === "direto" ? "direct" : state.settings.feeMode,
  }, state.settings);
  const draft = {
    id: `res-${crypto.randomUUID().slice(0, 8)}`,
    apartmentId: body.apartmentId,
    code: body.code || "",
    guestName: body.guestName || "Hospede",
    channel,
    checkIn: body.checkIn,
    checkOut: body.checkOut,
    checkInTime: body.checkInTime || state.settings.checkIn,
    checkOutTime: body.checkOutTime || state.settings.checkOut,
    nights,
    status,
    statusLabel: STATUS_LABELS[status] || status,
    nightlyPrice: Number(body.nightlyPrice || state.settings.baseNightly),
    discountRate: Number(body.discountRate || 0),
    gross: financial.bookingSubtotal,
    payout: financial.airbnbPayout,
    airbnbFee: financial.airbnbHostFee,
    ownerNet: financial.ownerNet,
    phoneHint: body.phoneHint || "",
    source: "Cadastro manual Gabriel OS",
    amountSource: "cadastro_manual",
    reconciliationStatus: "manual",
    tags,
    notes: body.notes || "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const errors = validateReservation(state, draft);
  if (errors.length) return { errors };
  state.reservations.push(draft);
  state.activityLog = [
    { at: new Date().toISOString(), type: "reservation_created", message: `Reserva criada: ${draft.guestName} em ${draft.checkIn}.` },
    ...(state.activityLog || []),
  ];
  saveState(state);
  return { state };
}

function updateReservation(state, id, body) {
  const index = state.reservations.findIndex((reservation) => reservation.id === id);
  if (index === -1) return { notFound: true };
  const allowedFields = ["apartmentId", "code", "guestName", "channel", "checkIn", "checkOut", "checkInTime", "checkOutTime", "status", "nightlyPrice", "discountRate", "phoneHint", "tags", "notes"];
  const patch = Object.fromEntries(Object.entries(body).filter(([key]) => allowedFields.includes(key)));
  const updated = { ...state.reservations[index], ...patch, updatedAt: new Date().toISOString() };
  if (body.tags) updated.tags = uniqueTags(body.tags);
  if (!["airbnb", "direto"].includes(updated.channel)) updated.channel = "airbnb";
  updated.discountRate = Math.max(0, Math.min(1, Number(updated.discountRate || 0)));
  updated.nightlyPrice = Math.max(0, Number(updated.nightlyPrice || 0));
  updated.nights = daysBetween(updated.checkIn, updated.checkOut);
  updated.statusLabel = STATUS_LABELS[updated.status] || updated.status;
  const shouldRecalculateFinancials = ["checkIn", "checkOut", "nightlyPrice", "discountRate"].some((key) => Object.prototype.hasOwnProperty.call(body, key));
  if (shouldRecalculateFinancials) {
    const financial = calculateStay({
      nights: updated.nights,
      nightlyPrice: updated.nightlyPrice,
      discountRate: updated.discountRate,
      feeMode: updated.channel === "direto" || updated.tags?.includes("hospedagem_externa") ? "direct" : state.settings.feeMode,
    }, state.settings);
    updated.gross = financial.bookingSubtotal;
    updated.payout = financial.airbnbPayout;
    updated.airbnbFee = financial.airbnbHostFee;
    updated.ownerNet = financial.ownerNet;
  }
  const errors = validateReservation(state, updated, id);
  if (errors.length) return { errors };
  state.reservations[index] = updated;
  state.activityLog = [
    { at: new Date().toISOString(), type: "reservation_updated", message: `Reserva atualizada: ${updated.guestName}.` },
    ...(state.activityLog || []),
  ];
  saveState(state);
  return { state };
}

function updateApartment(state, id, body) {
  const index = state.apartments.findIndex((apartment) => apartment.id === id);
  if (index === -1) return { notFound: true };
  const allowedFields = ["name", "status", "capacity", "baseNightly", "checkIn", "checkOut", "notes"];
  const patch = Object.fromEntries(Object.entries(body).filter(([key]) => allowedFields.includes(key)));
  state.apartments[index] = { ...state.apartments[index], ...patch };
  state.activityLog = [
    { at: new Date().toISOString(), type: "apartment_updated", message: `${state.apartments[index].name} atualizado.` },
    ...(state.activityLog || []),
  ];
  saveState(state);
  return { state };
}

module.exports = {
  loadState,
  saveState,
  buildSeedState,
  enrichState,
  importCalendar,
  updateSettings,
  createReservation,
  updateReservation,
  updateApartment,
  calculateStay,
};

const {
  loadState,
  buildSeedState,
  saveState,
  enrichState,
  importCalendar,
  updateSettings,
  createReservation,
  updateReservation,
  updateApartment,
  calculateStay,
} = require("../services/state-service");
const { jsonResponse, readBody } = require("./responses");
const { APP_VERSION, ALLOW_RESET_SEED } = require("../config");
const { getPersistenceStatus } = require("../repositories/state-repository");

async function handleApi(req, res, pathname) {
  if (req.method === "GET" && pathname === "/api/health") {
    return jsonResponse(res, 200, {
      ok: true,
      service: "gabriel-os-airbnb-control",
      version: APP_VERSION,
      checkedAt: new Date().toISOString(),
    });
  }

  if (req.method === "GET" && pathname === "/api/ready") {
    const state = loadState();
    return jsonResponse(res, 200, {
      ok: true,
      service: "gabriel-os-airbnb-control",
      version: APP_VERSION,
      generatedAt: state.generatedAt,
      updatedAt: state.updatedAt || state.generatedAt,
      persistence: getPersistenceStatus(),
      checkedAt: new Date().toISOString(),
    });
  }

  const state = loadState();

  if (req.method === "GET" && pathname === "/api/state") {
    return jsonResponse(res, 200, enrichState(state));
  }

  if (req.method === "POST" && pathname === "/api/reset-seed") {
    if (!ALLOW_RESET_SEED) return jsonResponse(res, 403, { error: "Reset de seed desabilitado neste ambiente." });
    const seed = buildSeedState();
    saveState(seed);
    return jsonResponse(res, 200, enrichState(seed));
  }

  if (req.method === "POST" && pathname === "/api/import-calendar") {
    return jsonResponse(res, 200, enrichState(importCalendar(state)));
  }

  if (req.method === "POST" && pathname === "/api/simulate") {
    const input = await readBody(req);
    return jsonResponse(res, 200, calculateStay(input, state.settings));
  }

  if (req.method === "PATCH" && pathname === "/api/settings") {
    const body = await readBody(req);
    return jsonResponse(res, 200, enrichState(updateSettings(state, body)));
  }

  if (req.method === "POST" && pathname === "/api/reservations") {
    const body = await readBody(req);
    const result = createReservation(state, body);
    if (result.errors) return jsonResponse(res, 409, { errors: result.errors });
    return jsonResponse(res, 201, enrichState(result.state));
  }

  const reservationMatch = pathname.match(/^\/api\/reservations\/([^/]+)$/);
  if (reservationMatch && req.method === "PATCH") {
    const body = await readBody(req);
    const result = updateReservation(state, reservationMatch[1], body);
    if (result.notFound) return jsonResponse(res, 404, { error: "Reserva nao encontrada." });
    if (result.errors) return jsonResponse(res, 409, { errors: result.errors });
    return jsonResponse(res, 200, enrichState(result.state));
  }

  const apartmentMatch = pathname.match(/^\/api\/apartments\/([^/]+)$/);
  if (apartmentMatch && req.method === "PATCH") {
    const body = await readBody(req);
    const result = updateApartment(state, apartmentMatch[1], body);
    if (result.notFound) return jsonResponse(res, 404, { error: "Apartamento nao encontrado." });
    return jsonResponse(res, 200, enrichState(result.state));
  }

  return jsonResponse(res, 404, { error: "Endpoint nao encontrado." });
}

module.exports = {
  handleApi,
};

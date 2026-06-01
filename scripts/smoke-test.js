const assert = require("assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const temporaryDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "airbnb-control-smoke-"));
process.env.AIRBNB_DATA_DIR = temporaryDataDir;

const { createAirbnbControlServer } = require("../src/app");

function requestJson(port, path, options = {}) {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  }).then(async (response) => {
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(`${response.status} ${JSON.stringify(payload)}`);
    }
    return payload;
  });
}

async function main() {
  const server = createAirbnbControlServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const health = await requestJson(port, "/api/health");
    assert.equal(health.ok, true);
    assert.equal(health.service, "gabriel-os-airbnb-control");
    assert.equal(health.version, 6);
    const ready = await requestJson(port, "/api/ready");
    assert.equal(ready.persistence.driver, "json-file");
    assert.equal(ready.persistence.backupEnabled, true);

    const state = await requestJson(port, "/api/state");
    assert.ok(state.metrics.liveReservations >= state.metrics.reportReservations);
    assert.ok(state.financialLiveSummary.totalRevenue >= state.financialLiveSummary.baselineRevenue);
    assert.ok(Array.isArray(state.apartments));
    assert.ok(Array.isArray(state.reservations));

    const simulation = await requestJson(port, "/api/simulate", {
      method: "POST",
      body: JSON.stringify({ nightlyPrice: 334, nights: 1, discountRate: 0 }),
    });
    assert.ok(simulation.guestPays > 0);
    assert.ok(simulation.airbnbPayout > 0);
    assert.ok(Number.isFinite(simulation.ownerNet));

    const invalidReservation = await fetch(`http://127.0.0.1:${port}/api/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apartmentId: "apt-invalido", checkIn: "2026-06-10", checkOut: "2026-06-11" }),
    });
    assert.equal(invalidReservation.status, 409);
    const invalidPayload = await fetch(`http://127.0.0.1:${port}/api/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    assert.equal(invalidPayload.status, 400);
    const resetDisabled = await fetch(`http://127.0.0.1:${port}/api/reset-seed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(resetDisabled.status, 403);

    const firstApartment = state.apartments[0];
    const blockedStart = "2099-01-10";
    const blockedEnd = "2099-01-12";
    const blocked = await requestJson(port, "/api/reservations", {
      method: "POST",
      body: JSON.stringify({
        apartmentId: firstApartment.id,
        guestName: "Bloqueio teste",
        checkIn: blockedStart,
        checkOut: blockedEnd,
        status: "blocked",
        nightlyPrice: 0,
      }),
    });
    assert.ok(blocked.reservations.some((reservation) => reservation.guestName === "Bloqueio teste"));
    const overlapResponse = await fetch(`http://127.0.0.1:${port}/api/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apartmentId: firstApartment.id,
        guestName: "Reserva sobreposta",
        checkIn: "2099-01-11",
        checkOut: "2099-01-13",
        status: "confirmed",
      }),
    });
    assert.equal(overlapResponse.status, 409);
    const invalidDateResponse = await fetch(`http://127.0.0.1:${port}/api/reservations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apartmentId: firstApartment.id,
        guestName: "Data impossivel",
        checkIn: "2099-02-31",
        checkOut: "2099-03-02",
        status: "confirmed",
      }),
    });
    assert.equal(invalidDateResponse.status, 409);

    console.log("Smoke test passed");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temporaryDataDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

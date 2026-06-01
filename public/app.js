const appState = {
  data: null,
  persona: "manager",
  view: "overview",
  selectedReservationId: null,
  selectedGuestKey: null,
  reservationSearch: "",
  reservationQuickFilter: "all",
  lastDataRefreshAt: null,
  lastCalendarSyncAt: null,
  isSyncing: false,
};

const calendarSyncStorageKey = "airbnb-control:last-calendar-sync";

const icons = {
  dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 13h6V4H4v9Zm10 7h6V4h-6v16ZM4 20h6v-4H4v4Z"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M7 3v4M17 3v4M4 9h16M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"/></svg>',
  bed: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 11V5M20 13v6M4 19v-8h11a5 5 0 0 1 5 5v3M4 15h16M8 11V8h4v3"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 19V5M4 19h16M8 16v-5M12 16V8M16 16v-3"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M16 19c0-2.2-1.8-4-4-4H8c-2.2 0-4 1.8-4 4M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM20 19c0-1.9-1.1-3.4-2.8-4.2M16.5 3.5a3.5 3.5 0 0 1 0 7"/></svg>',
};

const statusOrder = ["in_house", "confirmed", "pending", "blocked", "completed", "cancelled", "no_show"];
const reservationQuickFilters = [
  ["all", "Todas"],
  ["today_in", "Entradas hoje"],
  ["today_out", "Saidas hoje"],
  ["in_house", "Em hospedagem"],
  ["value_pending", "Valor pendente"],
  ["external", "Por fora"],
  ["attention", "Atencao"],
];
const scenarioDefs = [
  ["Sem desconto", 1, 0],
  ["Ultima hora", 1, 0.05],
  ["Antecipada", 1, 0.07],
  ["Semanal", 7, 0.10],
  ["Mensal", 28, 0.20],
];

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function brl(value) {
  return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  }[char]));
}

function formatDate(value) {
  if (!value) return "-";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function dateShort(value) {
  const date = new Date(`${value}T12:00:00`);
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function todayIso() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function currentMonth() {
  return todayIso().slice(0, 7);
}

function formatRefreshTime(value, includeDate = false) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    ...(includeDate ? { day: "2-digit", month: "2-digit" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function markDataRefresh({ calendarSynced = false } = {}) {
  const now = new Date().toISOString();
  appState.lastDataRefreshAt = now;
  if (!calendarSynced) return;
  appState.lastCalendarSyncAt = now;
  try {
    window.localStorage.setItem(calendarSyncStorageKey, now);
  } catch (_) {
    // The timestamp remains available for the current session.
  }
}

function loadCalendarSyncTimestamp() {
  try {
    const storedTimestamp = window.localStorage.getItem(calendarSyncStorageKey);
    appState.lastCalendarSyncAt = storedTimestamp && !Number.isNaN(new Date(storedTimestamp).getTime())
      ? storedTimestamp
      : null;
  } catch (_) {
    appState.lastCalendarSyncAt = null;
  }
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function iso(date) {
  return date.toISOString().slice(0, 10);
}

function daysBetween(start, end) {
  const a = new Date(`${start}T00:00:00`);
  const b = new Date(`${end}T00:00:00`);
  return Math.max(1, Math.round((b - a) / 86400000));
}

function statusLabel(status) {
  return appState.data?.statusLabels?.[status] || status;
}

function statusClass(status) {
  return ["blocked", "cancelled", "pending", "completed", "in_house"].includes(status) ? status : "";
}

function tagDefinition(tag) {
  return appState.data?.tagDefinitions?.[tag] || { label: tag, type: "info" };
}

function tagChips(tags = []) {
  return tags.map((tag) => {
    const definition = tagDefinition(tag);
    const type = ["info", "good", "warn", "danger"].includes(definition.type) ? definition.type : "info";
    return `<span class="tag-chip ${type}">${escapeHtml(definition.label)}</span>`;
  }).join("");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const payload = await response.json();
  if (!response.ok) {
    const message = payload.errors?.join(" ") || payload.error || "Falha na operacao.";
    throw new Error(message);
  }
  return payload;
}

function showAlert(message, type = "success") {
  const host = $("#alertHost");
  host.innerHTML = `<div class="alert ${type}">${escapeHtml(message)}</div>`;
  window.setTimeout(() => {
    if (host.textContent === message) host.innerHTML = "";
  }, 3800);
}

function calculateStay(input) {
  const settings = appState.data.settings;
  const nights = Math.max(1, Number(input.nights || 1));
  const nightlyPrice = Number(input.nightlyPrice || settings.baseNightly);
  const discountRate = Number(input.discountRate || 0);
  const feeMode = input.feeMode || settings.feeMode;
  const grossAccommodation = nightlyPrice * nights;
  const bookingSubtotal = grossAccommodation * (1 - discountRate);
  const hostFeeRate = feeMode === "direct" ? 0 : (feeMode === "split" ? settings.splitHostFeeRate : settings.singleHostFeeRate);
  const guestFeeRate = feeMode === "direct" ? 0 : (feeMode === "split" ? settings.splitGuestFeeRate : 0);
  const airbnbHostFee = bookingSubtotal * hostFeeRate;
  const airbnbGuestFee = bookingSubtotal * guestFeeRate;
  const airbnbPayout = bookingSubtotal - airbnbHostFee;
  const adminFee = airbnbPayout * settings.adminFeeRate;
  const fixedMonthly =
    settings.costs.condoMonthlyPerApartment +
    settings.costs.iptuMonthlyPerApartment +
    settings.costs.internetMonthlyBuilding / settings.apartments;
  const operatingCosts =
    settings.costs.cleaningPerTurnover +
    settings.costs.laundryPerTurnover +
    (settings.costs.energyPerNight + settings.costs.waterPerNight) * nights +
    (fixedMonthly / 30) * nights;
  const ownerNet = airbnbPayout - adminFee - operatingCosts;
  const round = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
  return {
    guestPays: round(bookingSubtotal + airbnbGuestFee),
    airbnbPayout: round(airbnbPayout),
    operatingCosts: round(operatingCosts),
    ownerNet: round(ownerNet),
  };
}

function setIcons() {
  $$("[data-icon]").forEach((node) => {
    node.innerHTML = icons[node.dataset.icon] || "";
  });
}

function fillTagFilterOptions() {
  const select = $("#tagFilter");
  if (!select || !appState.data) return;
  const current = select.value || "all";
  const options = Object.entries(appState.data.tagDefinitions || {})
    .map(([value, definition]) => `<option value="${escapeHtml(value)}">${escapeHtml(definition.label)}</option>`)
    .join("");
  select.innerHTML = `<option value="all">Todas</option>${options}`;
  select.value = [...select.options].some((option) => option.value === current) ? current : "all";
}

async function syncCalendar() {
  appState.isSyncing = true;
  renderSyncStatus();
  try {
    appState.data = await api("/api/import-calendar", { method: "POST", body: "{}" });
    markDataRefresh({ calendarSynced: true });
    fillTagFilterOptions();
    showAlert("Calendario local reimportado. Reservas manuais foram preservadas.");
    render();
  } catch (error) {
    showAlert(error.message, "error");
  } finally {
    appState.isSyncing = false;
    renderSyncStatus();
  }
}

function bindNavigation() {
  $$(".nav-item, .mobile-nav-item").forEach((button) => {
    button.addEventListener("click", () => {
      appState.view = button.dataset.view;
      render();
    });
  });

  $$(".persona").forEach((button) => {
    button.addEventListener("click", () => {
      appState.persona = button.dataset.persona;
      render();
    });
  });

  $("#syncCalendarBtn").addEventListener("click", syncCalendar);
  $("#syncCalendarMobileBtn").addEventListener("click", syncCalendar);

  $("#calendarMonth").addEventListener("input", renderCalendar);
  $("#statusFilter").addEventListener("input", renderReservations);
  $("#tagFilter").addEventListener("input", renderReservations);
  $("#reservationSearch").addEventListener("input", (event) => {
    appState.reservationSearch = event.currentTarget.value;
    renderReservations();
  });
  ["simNightly", "simNights", "simDiscount", "scenarioPrice", "simFeeMode", "simSingleFee", "simSplitHostFee", "simAdminFee", "simTargetNet", "simCleaning", "simLaundry", "simEnergy", "simWater", "simInternet", "simIptu"].forEach((id) => {
    const el = $(`#${id}`);
    if (el) {
      el.addEventListener("input", renderFinance);
      el.addEventListener("change", renderFinance);
    }
  });

  $("#reservationForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    body.nightlyPrice = Number(body.nightlyPrice || appState.data.settings.baseNightly);
    try {
      appState.data = await api("/api/reservations", { method: "POST", body: JSON.stringify(body) });
      markDataRefresh();
      event.currentTarget.reset();
      event.currentTarget.nightlyPrice.value = appState.data.settings.baseNightly;
      showAlert("Reserva criada e validada contra conflitos.");
      render();
    } catch (error) {
      showAlert(error.message, "error");
    }
  });

  $("#costSettingsForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      baseNightly: Number(form.get("baseNightly")),
      adminFeeRate: Number(form.get("adminFeeRate")) / 100,
      feeMode: form.get("feeMode"),
      costs: {
        cleaningPerTurnover: Number(form.get("cleaningPerTurnover")),
        laundryPerTurnover: Number(form.get("laundryPerTurnover")),
        energyPerNight: Number(form.get("energyPerNight")),
        waterPerNight: Number(form.get("waterPerNight")),
        internetMonthlyBuilding: Number(form.get("internetMonthlyBuilding")),
        iptuMonthlyPerApartment: Number(form.get("iptuMonthlyPerApartment")),
        condoMonthlyPerApartment: Number(form.get("condoMonthlyPerApartment")),
      },
    };
    try {
      appState.data = await api("/api/settings", { method: "PATCH", body: JSON.stringify(body) });
      markDataRefresh();
      $("#simNightly").value = appState.data.settings.baseNightly;
      $("#scenarioPrice").value = appState.data.settings.baseNightly;
      showAlert("Premissas atualizadas. Simulador e reservas manuais foram recalculados.");
      render();
    } catch (error) {
      showAlert(error.message, "error");
    }
  });
}

function renderShell() {
  $$(".nav-item, .mobile-nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === appState.view));
  $$(".persona").forEach((button) => button.classList.toggle("active", button.dataset.persona === appState.persona));
  $$(".view").forEach((panel) => panel.classList.toggle("active", panel.dataset.viewPanel === appState.view));

  const titles = {
    overview: ["Visao geral", appState.persona === "manager" ? "Prioridade para operacao, limpeza e apoio ao hospede." : "Prioridade para desempenho, repasse e simulacoes."],
    calendar: ["Calendario", "Historico e disponibilidade escutados do iCal e registros locais."],
    reservations: ["Reservas", "Concilie transacoes, status, tags e perfil operacional."],
    guests: ["Hospedes", "CRM consolidado para qualidade, recorrencia e historico."],
    finance: ["Financas", "Simulacao de preco, relatorio validado e oportunidades de margem."],
  };
  $("#pageTitle").textContent = titles[appState.view][0];
  $("#pageSubtitle").textContent = titles[appState.view][1];
  renderSyncStatus();
}

function renderSyncStatus() {
  const freshness = $("#dataFreshness");
  const syncButton = $("#syncCalendarBtn");
  const syncMobileButton = $("#syncCalendarMobileBtn");
  const syncLabel = $("#syncCalendarLabel");
  const syncStatus = $("#syncCalendarStatus");
  const syncMeta = syncStatus?.parentElement;
  if (!freshness || !syncButton || !syncMobileButton || !syncLabel || !syncStatus || !syncMeta) return;

  freshness.classList.toggle("ready", Boolean(appState.lastDataRefreshAt));
  freshness.classList.toggle("syncing", appState.isSyncing);
  syncMeta.classList.toggle("synced", Boolean(appState.lastCalendarSyncAt));
  syncMeta.classList.toggle("syncing", appState.isSyncing);
  $("#dataFreshnessLabel").textContent = appState.isSyncing ? "Sincronizando iCal" : "Dados atualizados";
  $("#dataFreshnessTime").textContent = appState.lastDataRefreshAt
    ? `${formatRefreshTime(appState.lastDataRefreshAt)} · horário local`
    : "Aguardando carregamento";
  syncStatus.textContent = appState.isSyncing
    ? "Sincronizando agenda..."
    : (appState.lastCalendarSyncAt
      ? `Última reimportação: ${formatRefreshTime(appState.lastCalendarSyncAt, true)}`
      : "Reimporte para confirmar a agenda");
  syncButton.disabled = appState.isSyncing;
  syncMobileButton.disabled = appState.isSyncing;
  syncLabel.textContent = appState.isSyncing ? "Sincronizando..." : "Reimportar iCal";
}

function renderMetrics() {
  const metrics = appState.data.metrics;
  $("#metricReservations").textContent = metrics.liveReservations || metrics.reservations;
  $("#metricNights").textContent = `${metrics.liveNights || metrics.occupiedNights}`;
  $("#metricPayout").textContent = brl(metrics.liveTotalRevenue || metrics.payout);
  $("#metricOwnerNet").textContent = brl(metrics.liveGrossProfit || metrics.ownerNet);
}

function apartmentName(apartmentId) {
  return appState.data.apartments.find((item) => item.id === apartmentId)?.name || "-";
}

function getOperationalDigest() {
  const today = todayIso();
  const tomorrow = iso(addDays(new Date(`${today}T12:00:00`), 1));
  const activeStatuses = new Set(["pending", "confirmed", "in_house"]);
  const liveReservations = appState.data.reservations.filter((reservation) => !["blocked", "cancelled", "no_show"].includes(reservation.status));
  const checkInsToday = liveReservations.filter((reservation) => reservation.checkIn === today);
  const checkOutsToday = liveReservations.filter((reservation) => reservation.checkOut === today);
  const next48 = liveReservations.filter((reservation) => reservation.checkIn >= today && reservation.checkIn <= tomorrow);
  const pendingValues = appState.data.reservations.filter((reservation) => reservation.tags?.includes("valor_pendente"));
  const turnovers = checkOutsToday.filter((out) => liveReservations.some((incoming) => incoming.apartmentId === out.apartmentId && incoming.checkIn === out.checkOut));
  const occupiedApartmentIds = new Set(appState.data.reservations
    .filter((reservation) => activeStatuses.has(reservation.status) && reservation.checkIn <= today && reservation.checkOut > today)
    .map((reservation) => reservation.apartmentId));
  const freeApartments = appState.data.apartments.filter((apartment) => !occupiedApartmentIds.has(apartment.id));
  return { today, tomorrow, checkInsToday, checkOutsToday, next48, pendingValues, turnovers, freeApartments };
}

function renderTodayOps() {
  const digest = getOperationalDigest();
  const host = $("#todayOps");
  const hasAttention = digest.turnovers.length > 0 || digest.pendingValues.length > 0;
  const hasMovement = digest.checkInsToday.length > 0 || digest.checkOutsToday.length > 0;
  const riskText = digest.turnovers.length
    ? `${digest.turnovers.length} virada(s) no mesmo dia: ${digest.turnovers.map((item) => apartmentName(item.apartmentId)).join(", ")}`
    : (digest.pendingValues.length ? `${digest.pendingValues.length} reserva(s) sem valor confirmado` : "Sem risco operacional crítico hoje");
  const operationLabel = hasAttention ? "Operação requer atenção" : (hasMovement ? "Operação em andamento" : "Operação tranquila");
  const operationDetail = hasAttention
    ? "Priorize as pendências sinalizadas antes das próximas entradas."
    : (hasMovement ? "Acompanhe os horários previstos e a preparação das unidades." : "Sem ações críticas identificadas para hoje.");
  const cards = [
    ["Entradas hoje", digest.checkInsToday.length, digest.checkInsToday.map((item) => `${apartmentName(item.apartmentId)} · ${item.guestName}`).join(" | ") || "Nenhum check-in hoje", digest.checkInsToday.length ? "active" : ""],
    ["Saídas hoje", digest.checkOutsToday.length, digest.checkOutsToday.map((item) => `${apartmentName(item.apartmentId)} · ${item.guestName}`).join(" | ") || "Nenhum check-out hoje", digest.checkOutsToday.length ? "active" : ""],
    ["Próximas 48h", digest.next48.length, digest.next48.map((item) => `${formatDate(item.checkIn)} ${apartmentName(item.apartmentId)}`).join(" | ") || "Sem entradas nas próximas 48h", digest.next48.length ? "active" : ""],
    ["Risco atual", digest.turnovers.length + digest.pendingValues.length, riskText, hasAttention ? "attention" : "ok"],
    ["Aptos livres", digest.freeApartments.length, digest.freeApartments.map((item) => item.name).join(", ") || "Todos ocupados/bloqueados", ""],
  ];
  host.classList.toggle("attention", hasAttention);
  host.innerHTML = `
    <div class="today-banner-head">
      <div>
        <div class="today-banner-title">Hoje e próximas 48h</div>
        <div class="today-banner-subtitle">Check-in 13h · Check-out 10h · Janela de limpeza 3h</div>
      </div>
      <div class="today-banner-actions">
        <div class="today-date-badge">${formatDate(digest.today)}</div>
        <button class="btn btn-secondary btn-sm" type="button" data-view-jump="reservations">Ver reservas</button>
      </div>
    </div>
    <div class="operation-summary ${hasAttention ? "attention" : (hasMovement ? "active" : "ok")}">
      <span class="operation-summary-dot"></span>
      <strong>${operationLabel}</strong>
      <span>${operationDetail}</span>
    </div>
    <div class="today-cards-grid">
      ${cards.map(([label, value, detail, tone]) => `
        <div class="today-card ${tone}">
          <div class="today-card-label">${label}</div>
          <div class="today-card-value">${value}</div>
          <div class="today-card-desc">${escapeHtml(detail)}</div>
        </div>
      `).join("")}
    </div>
  `;
  $("[data-view-jump='reservations']")?.addEventListener("click", () => {
    appState.view = "reservations";
    render();
  });
}

function reservationsForApartment(apartmentId) {
  return appState.data.reservations
    .filter((reservation) => reservation.apartmentId === apartmentId)
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn));
}

function activeOrNextReservation(apartmentId) {
  const today = todayIso();
  const reservations = reservationsForApartment(apartmentId)
    .filter((reservation) => !["blocked", "cancelled", "no_show"].includes(reservation.status));
  const active = reservations.find((reservation) => reservation.checkIn <= today && reservation.checkOut > today);
  if (active) return { type: "active", reservation: active };
  const next = reservations.find((reservation) => reservation.checkIn > today);
  return next ? { type: "next", reservation: next } : null;
}

function renderApartments() {
  const host = $("#apartmentCards");
  const aptColors = ["var(--teal)", "var(--blue)", "var(--amber)", "var(--purple)"];
  host.innerHTML = appState.data.apartments.map((apartment, aptIndex) => {
    const reservations = reservationsForApartment(apartment.id).filter((reservation) => reservation.status !== "blocked");
    const next = activeOrNextReservation(apartment.id);
    const today = todayIso();
    const checkOutToday = reservations.find((reservation) => reservation.checkOut === today);
    const checkInToday = reservations.find((reservation) => reservation.checkIn === today);
    const hasTurnover = Boolean(checkOutToday && checkInToday && checkOutToday.id !== checkInToday.id);
    const pendingValue = reservations.find((reservation) => reservation.tags?.includes("valor_pendente"));
    const nights = reservations.reduce((sum, reservation) => sum + Number(reservation.nights || 0), 0);
    const payout = reservations.reduce((sum, reservation) => sum + Number(reservation.payout || 0), 0);
    const nextText = next
      ? `${next.type === "active" ? "Em hospedagem" : "Próximo"}: ${next.reservation.guestName} ${next.type === "active" ? `até ${formatDate(next.reservation.checkOut)}` : `em ${formatDate(next.reservation.checkIn)}`}`
      : "Sem próxima estadia futura no calendário local.";
    const actionText = hasTurnover
      ? "Virada crítica: alinhar limpeza entre 10h e 13h."
      : (checkInToday ? "Entrada hoje: confirmar acesso e horário." : (checkOutToday ? "Saída hoje: conferir vistoria e limpeza." : "Sem ação crítica hoje."));
    const accentColor = aptColors[aptIndex % aptColors.length];
    return `
      <article class="apt-card" style="border-top: 3px solid ${accentColor}">
        <div class="apt-card-header">
          <div>
            <div class="apt-card-name">${escapeHtml(apartment.name)}</div>
            <div class="apt-card-id">${escapeHtml(apartment.listingId)}</div>
          </div>
          <span class="pill ${next?.type === 'active' ? 'in_house' : 'confirmed'}">${next?.type === 'active' ? 'Ocupado' : 'Disponível'}</span>
        </div>
        <div class="apt-card-meta">
          <div class="apt-meta-item"><div class="apt-meta-label">Noites</div><div class="apt-meta-value">${nights}</div></div>
          <div class="apt-meta-item"><div class="apt-meta-label">Repasse</div><div class="apt-meta-value" style="font-size:12px">${brl(payout)}</div></div>
          <div class="apt-meta-item"><div class="apt-meta-label">Diária</div><div class="apt-meta-value" style="font-size:12px">${brl(apartment.baseNightly)}</div></div>
        </div>
        <div style="font-size:12px;color:var(--ink-3);margin-top:8px;line-height:1.4">${escapeHtml(nextText)}</div>
        <div class="apt-action ${hasTurnover ? 'critical' : ''}">
          <strong>${hasTurnover ? '⚠ Prioridade alta' : 'Próxima ação'}</strong>
          <span>${escapeHtml(actionText)}</span>
        </div>
        ${pendingValue ? `<div style="margin-top:6px;font-size:11.5px;color:var(--amber);font-weight:600">⚠ Valor pendente: ${escapeHtml(pendingValue.guestName)}</div>` : ""}
      </article>
    `;
  }).join("");
}

function renderPriorities() {
  const pendingValues = appState.data.reservations.filter((reservation) => reservation.tags?.includes("valor_pendente"));
  const manager = [
    ["📋", "teal", "Checar pendências iCal", `${pendingValues.length} reserva(s) sem valor confirmado no CSV/relatório.`],
    ["🔄", "amber", "Revisar viradas", "Checar saída 10h, entrada 13h e prioridade de limpeza por apartamento."],
    ["🏷", "blue", "Atualizar tags", "Marcar hóspedes bons, externos, recorrentes ou casos que exigem atenção."],
  ];
  const owner = [
    ["💰", "green", "Conferir lucro bruto", `Base integrada aponta ${brl(appState.data.metrics.liveGrossProfit)} de lucro bruto atual.`],
    ["📊", "teal", "Direta vs. Airbnb", "Separar o recebido por fora do repasse Airbnb para prestação de contas clara."],
    ["🔢", "blue", "Simular diária", "Acessar a aba Finanças para ver o impacto dos descontos e da taxa única."],
  ];
  const list = appState.persona === "manager" ? manager : owner;
  $("#priorityList").innerHTML = list.map(([icon, color, title, desc]) => `
    <div class="priority-item">
      <div class="priority-icon ${color}">${icon}</div>
      <div class="priority-text"><strong>${title}</strong><span>${desc}</span></div>
    </div>
  `).join("");
}

function renderTimeline() {
  const today = todayIso();
  const items = appState.data.reservations
    .filter((reservation) => reservation.checkOut >= today && !["completed", "cancelled", "no_show"].includes(reservation.status))
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
    .slice(0, 8);
  $("#timeline").innerHTML = items.map((reservation) => {
    const apartment = appState.data.apartments.find((item) => item.id === reservation.apartmentId);
    const sameDayTurnover = appState.data.reservations.some((other) => (
      other.id !== reservation.id &&
      other.apartmentId === reservation.apartmentId &&
      other.checkIn === reservation.checkOut
    ));
    return `
      <article class="timeline-item">
        <span class="pill ${statusClass(reservation.status)}">${escapeHtml(statusLabel(reservation.status))}</span>
        <strong>${escapeHtml(apartment?.name || "-")} · ${escapeHtml(reservation.guestName)}</strong>
        <p>${formatDate(reservation.checkIn)} 13h → ${formatDate(reservation.checkOut)} 10h${sameDayTurnover ? ' · <span style="color:var(--amber);font-weight:600">⚠ Virada no mesmo dia</span>' : ''}</p>
        <div class="tag-row">${tagChips(reservation.tags)}</div>
      </article>
    `;
  }).join("") || `<div class="empty-state"><p>Nenhuma reserva ativa futura no calendário local.</p></div>`;
}

function renderCalendar() {
  if (!$("#calendarMonth").value) $("#calendarMonth").value = currentMonth();
  const month = $("#calendarMonth").value;
  const [year, monthIndex] = month.split("-").map(Number);
  const start = new Date(year, monthIndex - 1, 1);
  const end = new Date(year, monthIndex, 0);
  const daysCount = end.getDate();
  const days = Array.from({ length: daysCount }, (_, index) => iso(addDays(start, index)));
  const today = todayIso();
  const rows = [];
  rows.push(`<div class="calendar-row" style="--days:${daysCount}"><div class="calendar-cell head">Apto</div>${days.map((day) => `<div class="calendar-cell head ${day < today ? "past" : ""} ${day === today ? "today" : ""}">${dateShort(day)}</div>`).join("")}</div>`);
  for (const apartment of appState.data.apartments) {
    const cells = days.map((day) => {
      const event = appState.data.reservations.find((reservation) => reservation.apartmentId === apartment.id && reservation.checkIn <= day && reservation.checkOut > day);
      if (!event) return `<div class="calendar-cell ${day < today ? "past" : ""} ${day === today ? "today" : ""}"></div>`;
      const startsToday = event.checkIn === day;
      const startsBeforeMonth = day.endsWith("-01") && event.checkIn < day;
      const label = startsToday ? event.guestName.split(" ")[0] : (startsBeforeMonth ? "continua" : "");
      return `<div class="calendar-cell event ${statusClass(event.status)} ${day < today ? "past" : ""} ${day === today ? "today" : ""}">${escapeHtml(label)}</div>`;
    }).join("");
    rows.push(`<div class="calendar-row" style="--days:${daysCount}"><div class="calendar-cell apartment-name">${escapeHtml(apartment.name)}</div>${cells}</div>`);
  }
  $("#calendarGrid").innerHTML = `<div class="calendar-table">${rows.join("")}</div>`;

  const history = appState.data.reservations
    .filter((reservation) => reservation.checkOut < today && reservation.status !== "blocked")
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn))
    .slice(0, 12);
  $("#calendarHistory").innerHTML = `
    <h3>Historico recente</h3>
    <div class="history-list">
      ${history.map((reservation) => {
        const apartment = appState.data.apartments.find((item) => item.id === reservation.apartmentId);
        return `<article><span>${escapeHtml(apartment?.name || "-")}</span><strong>${escapeHtml(reservation.guestName)}</strong><p>${formatDate(reservation.checkIn)} a ${formatDate(reservation.checkOut)} · ${brl(reservation.payout)}</p>${tagChips(reservation.tags)}</article>`;
      }).join("")}
    </div>
  `;
}

function reservationMatchesQuickFilter(reservation) {
  const today = todayIso();
  const filter = appState.reservationQuickFilter;
  if (filter === "all") return true;
  if (filter === "today_in") return reservation.checkIn === today;
  if (filter === "today_out") return reservation.checkOut === today;
  if (filter === "in_house") return reservation.status === "in_house";
  if (filter === "value_pending") return reservation.tags?.includes("valor_pendente");
  if (filter === "external") return reservation.tags?.includes("hospedagem_externa");
  if (filter === "attention") return reservation.tags?.some((tag) => ["atencao", "revisar"].includes(tag));
  return true;
}

function reservationMatchesSearch(reservation) {
  const query = appState.reservationSearch.trim().toLowerCase();
  if (!query) return true;
  const haystack = [
    reservation.guestName,
    reservation.code,
    reservation.phoneHint,
    reservation.channel,
    apartmentName(reservation.apartmentId),
    ...(reservation.tags || []),
  ].join(" ").toLowerCase();
  return haystack.includes(query);
}

function renderReservationQuickFilters(reservations) {
  const today = todayIso();
  const counts = {
    all: reservations.length,
    today_in: reservations.filter((reservation) => reservation.checkIn === today).length,
    today_out: reservations.filter((reservation) => reservation.checkOut === today).length,
    in_house: reservations.filter((reservation) => reservation.status === "in_house").length,
    value_pending: reservations.filter((reservation) => reservation.tags?.includes("valor_pendente")).length,
    external: reservations.filter((reservation) => reservation.tags?.includes("hospedagem_externa")).length,
    attention: reservations.filter((reservation) => reservation.tags?.some((tag) => ["atencao", "revisar"].includes(tag))).length,
  };
  $("#reservationQuickFilters").innerHTML = reservationQuickFilters.map(([value, label]) => `
    <button class="qf-btn ${appState.reservationQuickFilter === value ? 'active' : ''}" data-quick-filter="${value}" type="button">
      ${label}<span class="qf-count">${counts[value] || 0}</span>
    </button>
  `).join("");
  $$("#reservationQuickFilters .qf-btn").forEach((button) => {
    button.addEventListener("click", () => {
      appState.reservationQuickFilter = button.dataset.quickFilter;
      renderReservations();
    });
  });
}

function renderReservations() {
  fillTagFilterOptions();
  const statusFilter = $("#statusFilter").value;
  const tagFilter = $("#tagFilter").value;
  const baseReservations = appState.data.reservations
    .filter((reservation) => statusFilter === "all" || reservation.status === statusFilter)
    .filter((reservation) => tagFilter === "all" || reservation.tags?.includes(tagFilter))
    .filter(reservationMatchesQuickFilter)
    .filter(reservationMatchesSearch);
  renderReservationQuickFilters(appState.data.reservations);
  const reservations = baseReservations
    .sort((a, b) => {
      const statusDiff = statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status);
      return statusDiff || b.checkIn.localeCompare(a.checkIn);
    });
  if (!reservations.some((reservation) => reservation.id === appState.selectedReservationId)) {
    appState.selectedReservationId = reservations[0]?.id || null;
  }

  const aptDotClass = (aptId) => {
    const idx = appState.data.apartments.findIndex((a) => a.id === aptId);
    return idx >= 1 ? `apt-${idx + 1}` : '';
  };
  $("#reservationList").innerHTML = reservations.map((reservation) => {
    const apartment = appState.data.apartments.find((item) => item.id === reservation.apartmentId);
    return `
      <div class="res-item ${reservation.id === appState.selectedReservationId ? 'selected' : ''}" data-reservation-id="${escapeHtml(reservation.id)}" role="button" tabindex="0">
        <div class="res-apt-dot ${aptDotClass(reservation.apartmentId)}"></div>
        <div>
          <div class="res-guest">${escapeHtml(reservation.guestName)}</div>
          <div class="res-dates">${escapeHtml(apartment?.name || '—')} · ${formatDate(reservation.checkIn)} → ${formatDate(reservation.checkOut)} · ${reservation.nights}n</div>
          <div class="tag-row" style="margin-top:4px">${tagChips(reservation.tags)}</div>
        </div>
        <div class="res-right">
          <span class="pill ${statusClass(reservation.status)}">${escapeHtml(statusLabel(reservation.status))}</span>
          <div class="res-amount">${reservation.payout ? brl(reservation.payout) : '—'}</div>
        </div>
      </div>
    `;
  }).join("") || `
    <div class="empty-state">
      <p>Nenhuma reserva encontrada. Limpe os filtros para ver a base completa.</p>
      <button id="clearReservationFilters" class="btn btn-secondary btn-sm" type="button">Limpar filtros</button>
    </div>
  `;

  $("#clearReservationFilters")?.addEventListener("click", () => {
    appState.reservationSearch = "";
    appState.reservationQuickFilter = "all";
    $("#reservationSearch").value = "";
    $("#statusFilter").value = "all";
    $("#tagFilter").value = "all";
    renderReservations();
  });

  $$(".res-item").forEach((item) => {
    item.addEventListener("click", () => {
      appState.selectedReservationId = item.dataset.reservationId;
      renderReservations();
    });
  });
  renderGuestProfile();
}

function renderGuestProfile() {
  const reservation = appState.data.reservations.find((item) => item.id === appState.selectedReservationId);
  const host = $("#guestProfile");
  if (!reservation) {
    $("#guestProfileHint").textContent = "Selecione uma reserva.";
    host.innerHTML = "";
    return;
  }
  const apartment = appState.data.apartments.find((item) => item.id === reservation.apartmentId);
  $("#guestProfileHint").textContent = `${apartment?.name || "-"} · ${reservation.code || reservation.channel}`;
  host.innerHTML = `
    <div class="profile-title">
      <h3>${escapeHtml(reservation.guestName)}</h3>
      <p>${escapeHtml(statusLabel(reservation.status))} · ${escapeHtml(reservation.channel)} · ${escapeHtml(reservation.reconciliationStatus || "sem conciliacao")}</p>
    </div>
    <div class="profile-grid">
      <div class="mini-field"><span>Codigo</span><b>${escapeHtml(reservation.code || "-")}</b></div>
      <div class="mini-field"><span>Telefone final</span><b>${escapeHtml(reservation.phoneHint || "-")}</b></div>
      <div class="mini-field"><span>Entrada</span><b>${formatDate(reservation.checkIn)} 13h</b></div>
      <div class="mini-field"><span>Saida</span><b>${formatDate(reservation.checkOut)} 10h</b></div>
      <div class="mini-field"><span>Repasse</span><b>${reservation.payout ? brl(reservation.payout) : "Pendente"}</b></div>
      <div class="mini-field"><span>Liquido simulado</span><b>${brl(reservation.ownerNet)}</b></div>
    </div>
    <label>Atualizar status
      <select id="profileStatus">
        ${Object.entries(appState.data.statusLabels).map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === reservation.status ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
      </select>
    </label>
    <div>
      <span class="field-label">Tags do hospede/reserva</span>
      <div class="tag-editor">
        ${Object.entries(appState.data.tagDefinitions || {}).map(([value, definition]) => `
          <label class="tag-check">
            <input type="checkbox" value="${escapeHtml(value)}" ${reservation.tags?.includes(value) ? "checked" : ""}>
            <span>${escapeHtml(definition.label)}</span>
          </label>
        `).join("")}
      </div>
    </div>
    <label>Observacoes internas
      <input id="profileNotes" value="${escapeHtml(reservation.notes || "")}" placeholder="Preferencias, pendencias, instrucoes de atendimento">
    </label>
    <button id="saveProfileBtn" class="primary-btn" type="button">Salvar perfil</button>
  `;
  $("#saveProfileBtn").addEventListener("click", async () => {
    try {
      const tags = $$("#guestProfile .tag-check input:checked").map((input) => input.value);
      appState.data = await api(`/api/reservations/${encodeURIComponent(reservation.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: $("#profileStatus").value,
          tags,
          notes: $("#profileNotes").value,
        }),
      });
      markDataRefresh();
      showAlert("Perfil atualizado sem recalcular valores conciliados.");
      render();
    } catch (error) {
      showAlert(error.message, "error");
    }
  });
}

function fillReservationFormOptions() {
  const select = $("#rfApt");
  if (select) select.innerHTML = appState.data.apartments.map((apartment) => `<option value="${escapeHtml(apartment.id)}">${escapeHtml(apartment.name)}</option>`).join("");
}

function normalizeGuestKey(name) {
  return String(name || "Hospede sem nome").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function buildGuests() {
  const reservations = appState.data.reservations.filter((reservation) => reservation.status !== "blocked");
  const map = new Map();
  for (const reservation of reservations) {
    const key = normalizeGuestKey(reservation.guestName);
    if (!map.has(key)) {
      map.set(key, { key, name: reservation.guestName, reservations: [], tags: new Set(), payout: 0, nights: 0 });
    }
    const guest = map.get(key);
    guest.reservations.push(reservation);
    guest.payout += Number(reservation.payout || 0);
    guest.nights += Number(reservation.nights || 0);
    (reservation.tags || []).forEach((tag) => guest.tags.add(tag));
  }
  return Array.from(map.values()).map((guest) => {
    guest.reservations.sort((a, b) => b.checkIn.localeCompare(a.checkIn));
    guest.tags = Array.from(guest.tags);
    guest.lastStay = guest.reservations[0]?.checkOut;
    guest.score = 50 + (guest.tags.includes("bom_hospede") ? 20 : 0) + (guest.tags.includes("preferencial") ? 15 : 0) + (guest.tags.includes("hospede_recorrente") ? 15 : 0) - (guest.tags.includes("atencao") ? 25 : 0);
    return guest;
  }).sort((a, b) => b.payout - a.payout || b.reservations.length - a.reservations.length);
}

function renderGuests() {
  const guests = buildGuests();
  if (!guests.some((guest) => guest.key === appState.selectedGuestKey)) {
    appState.selectedGuestKey = guests[0]?.key || null;
  }
  $("#guestCrmList").innerHTML = guests.map((guest) => {
    const initials = guest.name.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase();
    return `
      <div class="crm-item ${guest.key === appState.selectedGuestKey ? 'selected' : ''}" data-guest-key="${escapeHtml(guest.key)}" role="button" tabindex="0">
        <div class="crm-avatar">${escapeHtml(initials)}</div>
        <div>
          <div class="crm-name">${escapeHtml(guest.name)}</div>
          <div class="crm-meta">${guest.reservations.length} estadia(s) · ${guest.nights} diária(s)</div>
          <div class="tag-row" style="margin-top:4px">${tagChips(guest.tags)}</div>
        </div>
        <div class="crm-stats">
          <div class="crm-revenue">${brl(guest.payout)}</div>
          <div class="crm-stays">score ${Math.max(0, Math.min(100, guest.score))}</div>
        </div>
      </div>
    `;
  }).join("") || `<div class="empty-state"><p>Nenhum hóspede cadastrado.</p></div>`;
  $$(".crm-item").forEach((item) => {
    item.addEventListener("click", () => {
      appState.selectedGuestKey = item.dataset.guestKey;
      renderGuests();
    });
  });
  renderGuestCrmProfile(guests.find((guest) => guest.key === appState.selectedGuestKey));
}

function renderGuestCrmProfile(guest) {
  if (!guest) {
    $("#guestCrmHint").textContent = "Selecione um hospede.";
    $("#guestCrmProfile").innerHTML = "";
    return;
  }
  $("#guestCrmHint").textContent = `${guest.reservations.length} estadia(s) · ${brl(guest.payout)}`;
  $("#guestCrmProfile").innerHTML = `
    <div class="profile-title">
      <h3>${escapeHtml(guest.name)}</h3>
      <p>Score operacional ${Math.max(0, Math.min(100, guest.score))}/100</p>
    </div>
    <div class="profile-grid">
      <div class="mini-field"><span>Estadias</span><b>${guest.reservations.length}</b></div>
      <div class="mini-field"><span>Diarias</span><b>${guest.nights}</b></div>
      <div class="mini-field"><span>Receita</span><b>${brl(guest.payout)}</b></div>
      <div class="mini-field"><span>Ultima saida</span><b>${formatDate(guest.lastStay)}</b></div>
    </div>
    <div class="tag-row">${tagChips(guest.tags)}</div>
    <div class="guest-history">
      ${guest.reservations.map((reservation) => {
        const apartment = appState.data.apartments.find((item) => item.id === reservation.apartmentId);
        return `<article><strong>${escapeHtml(apartment?.name || "-")} · ${formatDate(reservation.checkIn)} a ${formatDate(reservation.checkOut)}</strong><p>${escapeHtml(statusLabel(reservation.status))} · ${escapeHtml(reservation.code || reservation.channel)} · ${reservation.payout ? brl(reservation.payout) : "valor pendente"}</p></article>`;
      }).join("")}
    </div>
  `;
}

function drawFinanceChart() {
  const canvas = $("#financeChart");
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  const pad = { l: 54, r: 16, t: 18, b: 36 };
  const selected = Number($("#simNightly").value || 334);
  const nights = Number($("#simNights").value || 1);
  const discountRate = Number($("#simDiscount").value || 0);
  const points = Array.from({ length: 80 }, (_, index) => 120 + index * 6);
  const data = points.map((price) => calculateStay({ nightlyPrice: price, nights, discountRate }));
  const maxY = Math.max(...data.flatMap((point) => [point.guestPays, point.airbnbPayout, point.ownerNet]), 100);
  const minY = Math.min(0, ...data.map((point) => point.ownerNet));
  const x = (price) => pad.l + ((price - 120) / (594 - 120)) * (width - pad.l - pad.r);
  const y = (value) => pad.t + (1 - (value - minY) / (maxY - minY)) * (height - pad.t - pad.b);
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = "#dce5ee";
  ctx.fillStyle = "#667789";
  ctx.font = "12px Inter, sans-serif";
  for (let i = 0; i < 4; i += 1) {
    const yy = pad.t + i * ((height - pad.t - pad.b) / 3);
    ctx.beginPath();
    ctx.moveTo(pad.l, yy);
    ctx.lineTo(width - pad.r, yy);
    ctx.stroke();
  }
  function line(key, color) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    data.forEach((point, index) => {
      const xx = x(points[index]);
      const yy = y(point[key]);
      if (index === 0) ctx.moveTo(xx, yy);
      else ctx.lineTo(xx, yy);
    });
    ctx.stroke();
  }
  line("guestPays", "#2f65b0");
  line("airbnbPayout", "#0f766e");
  line("ownerNet", "#a86714");
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = "#17202c";
  ctx.beginPath();
  ctx.moveTo(x(selected), pad.t);
  ctx.lineTo(x(selected), height - pad.b);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillText("Diaria", width / 2 - 18, height - 12);
}

function renderFinancialSummary() {
  const summary = appState.data.financialLiveSummary || appState.data.financialReport?.summary || {};
  const cards = [
    ["Reservas na base", summary.visibleReservations ?? "—", `${summary.visibleNights || 0} diárias integradas`, ""],
    ["Faturamento integrado", brl(summary.totalRevenue), `Relatório: ${brl(summary.baselineRevenue || summary.totalRevenue)}`, "teal"],
    ["Recebido por fora", brl(summary.directReceived), `Manual adicional: ${brl(summary.directManualRevenue || 0)}`, "amber"],
    ["Lucro bruto atual", brl(summary.grossOperatingProfit), `Adicionais manuais: ${brl(summary.manualOwnerNet || 0)}`, "green"],
  ];
  $("#financialSummary").innerHTML = cards.map(([label, value, hint, color]) => `
    <div class="fin-metric">
      <div class="fin-metric-label">${label}</div>
      <div class="fin-metric-value ${color}">${value}</div>
      <div class="fin-metric-sub">${hint}</div>
    </div>
  `).join("");
}

function renderFinanceInsights() {
  const summary = appState.data.financialLiveSummary || appState.data.financialReport?.summary || {};
  const pending = appState.data.reservations.filter((reservation) => reservation.tags?.includes("valor_pendente"));
  const direct = appState.data.reservations.filter((reservation) => reservation.tags?.includes("hospedagem_externa"));
  const confirmedAirbnb = appState.data.reservations.filter((reservation) => reservation.tags?.includes("relatorio_validado") && reservation.channel === "airbnb" && reservation.payout > 0);
  const avgConfirmed = confirmedAirbnb.length ? confirmedAirbnb.reduce((sum, reservation) => sum + reservation.payout, 0) / confirmedAirbnb.reduce((sum, reservation) => sum + reservation.nights, 0) : 0;
  const insights = [
    ["warn", "⚠", "Pendências de conciliação", `${pending.length} reserva(s) ainda sem valor confirmado. Quando o CSV atualizar, atribuir valor e remover a tag Valor pendente.`],
    ["info", "💳", "Receita direta", `${direct.length} hospedagem(ns) por fora somam ${brl(summary.directReceived || direct.reduce((sum, r) => sum + r.payout, 0))}. Mantenha tag separada para prestação de contas.`],
    ["info", "📊", "Diária média real", `Pelo relatório, a diária líquida confirmada ficou perto de ${brl(avgConfirmed)}. Analise contra descontos e ocupação.`],
    ["good", "✅", "Margem operacional", `Lucro bruto integrado: ${brl(summary.grossOperatingProfit)}. Próximo passo: substituir estimativas de energia, água, IPTU e lavanderia pelos valores reais.`],
  ];
  $("#financeInsights").innerHTML = insights.map(([type, icon, title, text]) => `
    <div class="insight-item ${type}">
      <span class="insight-icon">${icon}</span>
      <div><strong>${title}</strong>${text}</div>
    </div>
  `).join("");
}

function renderCostSettings() {
  const form = $("#costSettingsForm");
  if (!form) return;
  const settings = appState.data.settings;
  const costs = settings.costs;
  const setVal = (name, value) => { const el = form.elements[name]; if (el) el.value = value; };
  setVal("baseNightly", settings.baseNightly);
  setVal("adminFeeRate", Math.round(settings.adminFeeRate * 1000) / 10);
  setVal("feeMode", settings.feeMode);
  setVal("cleaningPerTurnover", costs.cleaningPerTurnover);
  setVal("laundryPerTurnover", costs.laundryPerTurnover);
  setVal("energyPerNight", costs.energyPerNight);
  setVal("waterPerNight", costs.waterPerNight);
  setVal("internetMonthlyBuilding", costs.internetMonthlyBuilding);
  setVal("iptuMonthlyPerApartment", costs.iptuMonthlyPerApartment);
  setVal("condoMonthlyPerApartment", costs.condoMonthlyPerApartment);
  if ($("#costSettingsHint")) $("#costSettingsHint").textContent = `${appState.data.metrics.manualReservations || 0} reserva(s) manual(is) são recalculadas com estas premissas.`;
}

function renderFinance() {
  const nightly = Number($("#simNightly")?.value || 334);
  const nights = Number($("#simNights")?.value || 1);
  const discountRate = Number($("#simDiscount")?.value || 0);
  const simulation = calculateStay({ nightlyPrice: nightly, nights, discountRate });

  if ($("#simNightlyLabel")) $("#simNightlyLabel").textContent = brl(nightly);
  if ($("#simGuestPays")) $("#simGuestPays").textContent = brl(simulation.guestPays);
  if ($("#simPayout")) $("#simPayout").textContent = brl(simulation.airbnbPayout);
  if ($("#simCosts")) $("#simCosts").textContent = brl(simulation.operatingCosts);
  if ($("#simOwnerNet")) {
    $("#simOwnerNet").textContent = brl(simulation.ownerNet);
    $("#simOwnerNet").className = `sim-card-value ${simulation.ownerNet >= 0 ? 'green' : 'red'}`;
  }

  // Floor calculations
  const settings = appState.data?.settings;
  if (settings) {
    const feeMode = $("#simFeeMode")?.value || settings.feeMode;
    const hostFeeRate = feeMode === "split"
      ? (Number($("#simSplitHostFee")?.value || 4) / 100)
      : (Number($("#simSingleFee")?.value || 16.93) / 100);
    const adminRate = Number($("#simAdminFee")?.value || 8) / 100;
    const targetNet = Number($("#simTargetNet")?.value || 100);
    const cleaning = Number($("#simCleaning")?.value || 60);
    const laundry = Number($("#simLaundry")?.value || 35);
    const energy = Number($("#simEnergy")?.value || 15);
    const water = Number($("#simWater")?.value || 5);
    const internet = Number($("#simInternet")?.value || 100);
    const iptu = Number($("#simIptu")?.value || 40);
    const fixedMonthly = (iptu + internet / 4);
    const opCosts = cleaning + laundry + (energy + water) * nights + (fixedMonthly / 30) * nights;
    const denominator = nights * (1 - discountRate) * (1 - hostFeeRate) * (1 - adminRate);
    const floorBreakEven = denominator > 0 ? Math.ceil(opCosts / denominator) : 0;
    const floorTarget = denominator > 0 ? Math.ceil((opCosts + targetNet) / denominator) : 0;
    const margin = simulation.airbnbPayout > 0 ? ((simulation.ownerNet / simulation.airbnbPayout) * 100).toFixed(1) + "%" : "—";
    if ($("#simFloorBreakEven")) $("#simFloorBreakEven").textContent = brl(floorBreakEven);
    if ($("#simFloorTarget")) $("#simFloorTarget").textContent = brl(floorTarget);
    if ($("#simOwnerMargin")) $("#simOwnerMargin").textContent = margin;
  }

  const scenarioPrice = Number($("#scenarioPrice")?.value || nightly);
  if ($("#scenarioTitle")) $("#scenarioTitle").textContent = `Calculados com diária-alvo de ${brl(scenarioPrice)}`;
  if ($("#scenarioRows")) {
    $("#scenarioRows").innerHTML = scenarioDefs.map(([label, scenarioNights, scenarioDiscount]) => {
      const row = calculateStay({ nightlyPrice: scenarioPrice, nights: scenarioNights, discountRate: scenarioDiscount });
      const ownerColor = row.ownerNet >= 0 ? 'color:var(--green)' : 'color:var(--red)';
      return `
        <tr>
          <td><strong>${label}</strong></td>
          <td style="text-align:center">${scenarioNights}</td>
          <td style="text-align:center">${(scenarioDiscount * 100).toFixed(0)}%</td>
          <td style="text-align:right">${brl(row.guestPays)}</td>
          <td style="text-align:right">${brl(row.airbnbPayout)}</td>
          <td style="text-align:right;font-weight:700;${ownerColor}">${brl(row.ownerNet)}</td>
        </tr>
      `;
    }).join("");
  }
  drawFinanceChart();
  renderFinancialSummary();
  renderFinanceInsights();
  renderCostSettings();
}

function render() {
  if (!appState.data) return;
  renderShell();
  renderMetrics();
  renderTodayOps();
  renderApartments();
  renderPriorities();
  renderTimeline();
  renderCalendar();
  renderReservations();
  renderGuests();
  fillReservationFormOptions();
  renderFinance();
}

async function boot() {
  setIcons();
  loadCalendarSyncTimestamp();
  renderSyncStatus();
  $("#calendarMonth").value = currentMonth();
  bindNavigation();
  try {
    appState.data = await api("/api/state");
    markDataRefresh();
    fillTagFilterOptions();
    render();
  } catch (error) {
    showAlert(error.message, "error");
  }
}

boot();

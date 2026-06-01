const { spawn } = require("child_process");

const intervalSeconds = Math.max(300, Number(process.env.AIRBNB_ICAL_SYNC_INTERVAL_SECONDS || 3600));
const reconcileUrl = process.env.AIRBNB_RECONCILE_URL || "http://airbnb-control:4178/api/import-calendar";

async function reconcileState() {
  try {
    const response = await fetch(reconcileUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    console.log("Estado operacional reconciliado apos sincronizacao iCal.");
  } catch (error) {
    console.error(`Falha ao reconciliar estado operacional: ${error.message}`);
  }
}

function runSync() {
  const child = spawn(process.execPath, [require.resolve("./sync-ical")], {
    stdio: "inherit",
    env: process.env,
  });
  child.on("exit", async (code) => {
    if (code) {
      console.error(`Sincronizacao iCal falhou com codigo ${code}. Nova tentativa no proximo ciclo.`);
      return;
    }
    await reconcileState();
  });
}

runSync();
setInterval(runSync, intervalSeconds * 1000);

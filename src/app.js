const http = require("http");
const { handleApi } = require("./http/api-router");
const { serveStatic } = require("./http/static-server");
const { jsonResponse } = require("./http/responses");
const { loadState } = require("./services/state-service");

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
}

function createAirbnbControlServer() {
  return http.createServer(async (req, res) => {
    try {
      setSecurityHeaders(res);
      const url = new URL(req.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url.pathname);
      } else {
        serveStatic(req, res, url.pathname);
      }
    } catch (error) {
      const statusCode = Number(error.statusCode || 500);
      if (statusCode >= 500) console.error(error);
      jsonResponse(res, statusCode, { error: statusCode >= 500 ? "Erro interno do servidor." : (error.message || "Requisicao invalida.") });
    }
  });
}

function startServer(options = {}) {
  const port = Number(options.port || globalThis.__AIRBNB_CONTROL_PORT || process.env.PORT || 4177);
  const host = options.host || process.env.HOST || "0.0.0.0";
  loadState();
  const server = createAirbnbControlServer();
  server.listen(port, host, () => {
    console.log(`Airbnb Control running at http://${host}:${port}`);
  });
  return server;
}

module.exports = {
  createAirbnbControlServer,
  startServer,
};

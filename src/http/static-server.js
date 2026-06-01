const fs = require("fs");
const path = require("path");
const { PUBLIC_DIR } = require("../config");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function staticHeaders(ext) {
  const headers = { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" };
  headers["Cache-Control"] = ext === ".html" ? "no-cache" : "public, max-age=300";
  return headers;
}

function serveStatic(req, res, pathname) {
  if (!["GET", "HEAD"].includes(req.method)) {
    res.writeHead(405, { Allow: "GET, HEAD" });
    return res.end("Method not allowed");
  }
  const safePath = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^[/\\]+/, "");
  const filePath = path.resolve(PUBLIC_DIR, safePath);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404);
      return res.end("Not found");
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, staticHeaders(ext));
    res.end(req.method === "HEAD" ? undefined : data);
  });
}

module.exports = {
  serveStatic,
};

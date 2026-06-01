globalThis.__AIRBNB_CONTROL_PORT = Number(process.env.PORT || 4178);
require("./server.js");

// Keeps the local dashboard process alive when launched by Windows helpers.
setInterval(() => {}, 2147483647);

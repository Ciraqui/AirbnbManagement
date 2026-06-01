const { DATA_DIR, DB_PATH } = require("../config");
const { ensureDir, readJson, writeJsonAtomic } = require("../lib/files");

function ensurePersistentData() {
  ensureDir(DATA_DIR);
}

function loadStateFile() {
  ensurePersistentData();
  return readJson(DB_PATH, null);
}

function saveStateFile(state) {
  ensurePersistentData();
  writeJsonAtomic(DB_PATH, state);
}

function getPersistenceStatus() {
  ensurePersistentData();
  return {
    driver: "json-file",
    writable: true,
    backupEnabled: true,
  };
}

module.exports = {
  loadStateFile,
  saveStateFile,
  getPersistenceStatus,
};

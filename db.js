const Database = require("better-sqlite3");
const path = require("path");

const db = new Database(path.join(__dirname, "plants.db"));

db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS plants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    species TEXT NOT NULL DEFAULT 'Unknown',
    watering_frequency_days INTEGER NOT NULL,
    last_watered_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS waterings (
    id TEXT PRIMARY KEY,
    plant_id TEXT NOT NULL,
    watered_at TEXT NOT NULL,
    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_waterings_plant_id ON waterings(plant_id);
`);

module.exports = db;

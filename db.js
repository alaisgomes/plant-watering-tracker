const Database = require("better-sqlite3");
const path = require("path");

const db = new Database(path.join(__dirname, "plants.db"));

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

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

  CREATE TABLE IF NOT EXISTS care_events (
    id TEXT PRIMARY KEY,
    plant_id TEXT NOT NULL,
    type TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    FOREIGN KEY (plant_id) REFERENCES plants(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_care_events_plant ON care_events(plant_id, type, occurred_at DESC);
`);

// Fertilizing columns were added after the first release, so patch older databases.
const plantColumns = new Set(db.pragma("table_info(plants)").map((c) => c.name));

if (!plantColumns.has("fertilizing_frequency_days")) {
  db.exec("ALTER TABLE plants ADD COLUMN fertilizing_frequency_days INTEGER");
}

if (!plantColumns.has("last_fertilized_at")) {
  db.exec("ALTER TABLE plants ADD COLUMN last_fertilized_at TEXT");
}

// One-time move of the old watering log into the unified care_events table.
const careEventCount = db.prepare("SELECT COUNT(*) AS n FROM care_events").get().n;

if (careEventCount === 0) {
  db.exec(`
    INSERT INTO care_events (id, plant_id, type, occurred_at)
    SELECT id, plant_id, 'water', watered_at FROM waterings
  `);
}

module.exports = db;

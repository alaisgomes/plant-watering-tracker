// Every SQL statement the tracker runs. index.js owns routing and response
// shaping; this module owns the database.

const { v4: uuidv4 } = require("uuid");
const db = require("./db");

// Plants
const insertPlant = db.prepare(`
  INSERT INTO plants (
    id, name, species, watering_frequency_days, fertilizing_frequency_days,
    last_watered_at, last_fertilized_at, created_at
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);
const selectAllPlants = db.prepare("SELECT * FROM plants");
const selectPlantById = db.prepare("SELECT * FROM plants WHERE id = ?");
const deletePlantById = db.prepare("DELETE FROM plants WHERE id = ?");
const updatePlantDetails = db.prepare(`
  UPDATE plants
  SET name = ?, species = ?, watering_frequency_days = ?, fertilizing_frequency_days = ?
  WHERE id = ?
`);

// Care events
const insertCareEvent = db.prepare(
  "INSERT INTO care_events (id, plant_id, type, occurred_at) VALUES (?, ?, ?, ?)"
);
const selectCareEvents = db.prepare(
  "SELECT id, type, occurred_at FROM care_events WHERE plant_id = ? ORDER BY occurred_at DESC"
);
const selectCareEventsByType = db.prepare(
  "SELECT id, type, occurred_at FROM care_events WHERE plant_id = ? AND type = ? ORDER BY occurred_at DESC"
);
const selectCareEventById = db.prepare(
  "SELECT id, plant_id, type, occurred_at FROM care_events WHERE id = ?"
);
const deleteCareEventById = db.prepare("DELETE FROM care_events WHERE id = ?");
const countCareEventsByType = db.prepare(
  "SELECT type, COUNT(*) AS n FROM care_events GROUP BY type"
);
const selectMostCaredFor = db.prepare(`
  SELECT p.id, p.name, COUNT(c.id) AS care_count
  FROM plants p
  JOIN care_events c ON c.plant_id = p.id
  WHERE c.type = ?
  GROUP BY p.id
  ORDER BY care_count DESC, p.name ASC
  LIMIT 1
`);

// Sortable columns for listPlants, keyed by the name clients pass as sortBy.
// A column name cannot be a bound parameter, so this map is also what keeps
// the interpolation below safe.
const SORT_COLUMNS = {
  name: "name",
  createdAt: "created_at",
  lastWateredAt: "last_watered_at",
  lastFertilizedAt: "last_fertilized_at",
  wateringFrequencyDays: "watering_frequency_days",
  fertilizingFrequencyDays: "fertilizing_frequency_days",
};

// Plant rows narrowed by species and ordered by any sortable column. An
// unknown sortBy leaves the rows unordered; callers validate it first so the
// client gets a 400 rather than a silent fallback.
function listPlants({ species, sortBy, order } = {}) {
  let sql = "SELECT * FROM plants";
  const params = [];

  if (species) {
    sql += " WHERE species LIKE ?";
    params.push(`%${species}%`);
  }

  const column = SORT_COLUMNS[sortBy];
  if (column) {
    const direction = order && order.toLowerCase() === "desc" ? "DESC" : "ASC";
    sql += ` ORDER BY ${column} ${direction}`;
  }

  return db.prepare(sql).all(...params);
}

// Build the "mark the plant cared for and log the event" transaction for one
// care type. Each type writes its own "last done" column, and a column name
// cannot be a bound parameter, so every type needs its own statement.
function buildCareRecorder(careKey, lastColumn) {
  const touchPlant = db.prepare(
    `UPDATE plants SET ${lastColumn} = ? WHERE id = ?`
  );

  return db.transaction((plantIds, occurredAt) => {
    for (const id of plantIds) {
      touchPlant.run(occurredAt, id);
      insertCareEvent.run(uuidv4(), id, careKey, occurredAt);
    }
  });
}

// Build the "undo one logged event" transaction for one care type.
//
// The plant's "last done" column is a cache of the newest matching event, so
// removing a row means recomputing it. MAX over no rows yields NULL, which
// correctly returns a plant to never-cared-for.
function buildCareEventRemover(careKey, lastColumn) {
  const recomputeLast = db.prepare(`
    UPDATE plants
    SET ${lastColumn} = (
      SELECT MAX(occurred_at) FROM care_events WHERE plant_id = ? AND type = ?
    )
    WHERE id = ?
  `);

  return db.transaction((eventId, plantId) => {
    deleteCareEventById.run(eventId);
    recomputeLast.run(plantId, careKey, plantId);
  });
}

module.exports = {
  insertPlant,
  selectAllPlants,
  selectPlantById,
  deletePlantById,
  updatePlantDetails,
  selectCareEvents,
  selectCareEventsByType,
  selectCareEventById,
  countCareEventsByType,
  selectMostCaredFor,
  SORT_COLUMNS,
  listPlants,
  buildCareRecorder,
  buildCareEventRemover,
};

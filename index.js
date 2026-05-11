const express = require("express");
const { v4: uuidv4 } = require("uuid");
const db = require("./db");

const app = express();
const PORT = 3000;

app.use(express.json());

// Prepared statements
const insertPlant = db.prepare(`
  INSERT INTO plants (id, name, species, watering_frequency_days, last_watered_at, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const selectPlantById = db.prepare("SELECT * FROM plants WHERE id = ?");
const deletePlantById = db.prepare("DELETE FROM plants WHERE id = ?");
const waterPlant = db.prepare("UPDATE plants SET last_watered_at = ? WHERE id = ?");
const insertWatering = db.prepare("INSERT INTO waterings (id, plant_id, watered_at) VALUES (?, ?, ?)");
const selectWateringsByPlant = db.prepare(
  "SELECT id, watered_at FROM waterings WHERE plant_id = ? ORDER BY watered_at DESC"
);

const recordWatering = db.transaction((plantId, wateredAt) => {
  waterPlant.run(wateredAt, plantId);
  insertWatering.run(uuidv4(), plantId, wateredAt);
});

const recordManyWaterings = db.transaction((plantIds, wateredAt) => {
  for (const id of plantIds) {
    waterPlant.run(wateredAt, id);
    insertWatering.run(uuidv4(), id, wateredAt);
  }
});

function formatPlant(row) {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    wateringFrequencyDays: row.watering_frequency_days,
    lastWateredAt: row.last_watered_at,
    createdAt: row.created_at,
  };
}

function addWateringStatus(plant) {
  const daysSinceWatered = plant.lastWateredAt
    ? Math.floor((Date.now() - new Date(plant.lastWateredAt)) / (1000 * 60 * 60 * 24))
    : null;

  return {
    ...plant,
    daysSinceWatered,
    needsWatering: daysSinceWatered === null || daysSinceWatered >= plant.wateringFrequencyDays,
  };
}

// CREATE - Add a new plant
app.post("/plants", (req, res) => {
  const { name, species, wateringFrequencyDays } = req.body;

  if (!name || !wateringFrequencyDays) {
    return res.status(400).json({ error: "name and wateringFrequencyDays are required" });
  }

  const plant = {
    id: uuidv4(),
    name,
    species: species || "Unknown",
    wateringFrequencyDays,
    lastWateredAt: null,
    createdAt: new Date().toISOString(),
  };

  insertPlant.run(plant.id, plant.name, plant.species, plant.wateringFrequencyDays, plant.lastWateredAt, plant.createdAt);
  res.status(201).json(plant);
});

const SORT_COLUMNS = {
  name: "name",
  createdAt: "created_at",
  lastWateredAt: "last_watered_at",
  wateringFrequencyDays: "watering_frequency_days",
};

// READ - Get all plants (supports ?species=, ?needsWatering=, ?sortBy=, ?order=)
app.get("/plants", (req, res) => {
  const { species, needsWatering, sortBy, order } = req.query;

  let sql = "SELECT * FROM plants";
  const params = [];

  if (species) {
    sql += " WHERE species LIKE ?";
    params.push(`%${species}%`);
  }

  if (sortBy) {
    const column = SORT_COLUMNS[sortBy];
    if (!column) {
      return res.status(400).json({
        error: `Invalid sortBy. Allowed: ${Object.keys(SORT_COLUMNS).join(", ")}`,
      });
    }
    const direction = order && order.toLowerCase() === "desc" ? "DESC" : "ASC";
    sql += ` ORDER BY ${column} ${direction}`;
  }

  const rows = db.prepare(sql).all(...params);
  let plants = rows.map((row) => addWateringStatus(formatPlant(row)));

  if (needsWatering !== undefined) {
    const want = needsWatering === "true";
    plants = plants.filter((p) => p.needsWatering === want);
  }

  res.json(plants);
});

// READ - Plants due to be watered within the next N days (default 3)
app.get("/plants/upcoming", (req, res) => {
  const days = req.query.days !== undefined ? Number(req.query.days) : 3;

  if (!Number.isFinite(days) || days < 0) {
    return res.status(400).json({ error: "days must be a non-negative number" });
  }

  const rows = db.prepare("SELECT * FROM plants").all();
  const plants = rows
    .map((row) => addWateringStatus(formatPlant(row)))
    .map((p) => {
      const daysUntilDue =
        p.lastWateredAt === null
          ? 0
          : p.wateringFrequencyDays - p.daysSinceWatered;
      return { ...p, daysUntilDue };
    })
    .filter((p) => p.daysUntilDue <= days)
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  res.json({ days, count: plants.length, plants });
});

// READ - Get a single plant by ID
app.get("/plants/:id", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  res.json(addWateringStatus(formatPlant(row)));
});

// UPDATE - Update a plant's details
app.put("/plants/:id", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  const { name, species, wateringFrequencyDays } = req.body;

  const updatedName = name || row.name;
  const updatedSpecies = species || row.species;
  const updatedFrequency = wateringFrequencyDays || row.watering_frequency_days;

  db.prepare("UPDATE plants SET name = ?, species = ?, watering_frequency_days = ? WHERE id = ?")
    .run(updatedName, updatedSpecies, updatedFrequency, req.params.id);

  const updated = selectPlantById.get(req.params.id);
  res.json(formatPlant(updated));
});

// Water every plant that is currently due
app.post("/plants/water-all", (req, res) => {
  const rows = db.prepare("SELECT * FROM plants").all();
  const plants = rows.map((row) => addWateringStatus(formatPlant(row)));
  const due = plants.filter((p) => p.needsWatering);

  const now = new Date().toISOString();
  if (due.length > 0) {
    recordManyWaterings(due.map((p) => p.id), now);
  }

  res.json({
    watered: due.length,
    wateredAt: due.length > 0 ? now : null,
    plants: due.map((p) => ({ id: p.id, name: p.name })),
  });
});

// Water a plant
app.post("/plants/:id/water", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  const now = new Date().toISOString();
  recordWatering(req.params.id, now);

  const plant = formatPlant({ ...row, last_watered_at: now });
  res.json({ message: `${plant.name} has been watered!`, plant });
});

// READ - Get a plant's watering history
app.get("/plants/:id/history", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  const history = selectWateringsByPlant.all(req.params.id).map((w) => ({
    id: w.id,
    wateredAt: w.watered_at,
  }));

  res.json({ plantId: req.params.id, count: history.length, history });
});

// DELETE - Remove a plant
app.delete("/plants/:id", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  deletePlantById.run(req.params.id);
  const plant = formatPlant(row);
  res.json({ message: `${plant.name} removed`, plant });
});

// READ - Aggregate stats across all plants
app.get("/stats", (req, res) => {
  const rows = db.prepare("SELECT * FROM plants").all();
  const plants = rows.map((row) => addWateringStatus(formatPlant(row)));

  const totalWaterings = db.prepare("SELECT COUNT(*) AS n FROM waterings").get().n;

  const topRow = db
    .prepare(`
      SELECT p.id, p.name, COUNT(w.id) AS watering_count
      FROM plants p
      JOIN waterings w ON w.plant_id = p.id
      GROUP BY p.id
      ORDER BY watering_count DESC, p.name ASC
      LIMIT 1
    `)
    .get();

  res.json({
    totalPlants: plants.length,
    plantsNeedingWater: plants.filter((p) => p.needsWatering).length,
    totalWaterings,
    mostWateredPlant: topRow
      ? { id: topRow.id, name: topRow.name, wateringCount: topRow.watering_count }
      : null,
  });
});

app.listen(PORT, () => {
  console.log(`Plant Watering Tracker running at http://localhost:${PORT}`);
});

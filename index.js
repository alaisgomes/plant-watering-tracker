const express = require("express");
const { v4: uuidv4 } = require("uuid");
const db = require("./db");

const app = express();
const PORT = 3000;

app.use(express.json());

// Care types share one code path: each one owns a frequency column, a
// "last done" column, and rows in care_events tagged with its key.
const CARE_TYPES = {
  water: {
    key: "water",
    label: "watering",
    pastTense: "watered",
    required: true,
    frequencyColumn: "watering_frequency_days",
    lastColumn: "last_watered_at",
    frequencyField: "wateringFrequencyDays",
    lastField: "lastWateredAt",
    route: "water",
  },
  fertilize: {
    key: "fertilize",
    label: "fertilizing",
    pastTense: "fertilized",
    required: false,
    frequencyColumn: "fertilizing_frequency_days",
    lastColumn: "last_fertilized_at",
    frequencyField: "fertilizingFrequencyDays",
    lastField: "lastFertilizedAt",
    route: "fertilize",
  },
};

const CARE_KEYS = Object.keys(CARE_TYPES);

// Prepared statements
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
const insertCareEvent = db.prepare(
  "INSERT INTO care_events (id, plant_id, type, occurred_at) VALUES (?, ?, ?, ?)"
);
const selectCareEvents = db.prepare(
  "SELECT id, type, occurred_at FROM care_events WHERE plant_id = ? ORDER BY occurred_at DESC"
);
const selectCareEventsByType = db.prepare(
  "SELECT id, type, occurred_at FROM care_events WHERE plant_id = ? AND type = ? ORDER BY occurred_at DESC"
);

// One "touch the plant, log the event" statement pair per care type. The
// column name cannot be a bound parameter, so build these up front.
for (const type of Object.values(CARE_TYPES)) {
  const touchPlant = db.prepare(
    `UPDATE plants SET ${type.lastColumn} = ? WHERE id = ?`
  );

  type.record = db.transaction((plantIds, occurredAt) => {
    for (const id of plantIds) {
      touchPlant.run(occurredAt, id);
      insertCareEvent.run(uuidv4(), id, type.key, occurredAt);
    }
  });
}

function formatPlant(row) {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    wateringFrequencyDays: row.watering_frequency_days,
    fertilizingFrequencyDays: row.fertilizing_frequency_days,
    lastWateredAt: row.last_watered_at,
    lastFertilizedAt: row.last_fertilized_at,
    createdAt: row.created_at,
  };
}

function daysSince(timestamp) {
  if (!timestamp) {
    return null;
  }
  return Math.floor((Date.now() - new Date(timestamp)) / (1000 * 60 * 60 * 24));
}

// Status for one care type on one plant. A null frequency means the owner
// is not tracking that kind of care, so the plant is never due for it.
function careStatus(plant, type) {
  const frequencyDays = plant[type.frequencyField];
  const lastAt = plant[type.lastField];

  if (frequencyDays === null || frequencyDays === undefined) {
    return {
      tracked: false,
      frequencyDays: null,
      lastAt: lastAt || null,
      daysSince: daysSince(lastAt),
      daysUntilDue: null,
      due: false,
    };
  }

  const elapsed = daysSince(lastAt);

  return {
    tracked: true,
    frequencyDays,
    lastAt: lastAt || null,
    daysSince: elapsed,
    daysUntilDue: elapsed === null ? 0 : frequencyDays - elapsed,
    due: elapsed === null || elapsed >= frequencyDays,
  };
}

function addCareStatus(plant) {
  const care = {};
  for (const key of CARE_KEYS) {
    care[key] = careStatus(plant, CARE_TYPES[key]);
  }

  return {
    ...plant,
    // Kept flat for existing clients; `care` is the full picture.
    daysSinceWatered: care.water.daysSince,
    needsWatering: care.water.due,
    needsFertilizing: care.fertilize.due,
    care,
  };
}

function allPlantsWithStatus() {
  return selectAllPlants.all().map((row) => addCareStatus(formatPlant(row)));
}

// Frequencies must be whole positive day counts. Optional care types also
// accept null, which turns tracking off.
function parseFrequency(value, type) {
  if (value === null && !type.required) {
    return { value: null };
  }

  const number = Number(value);

  if (!Number.isInteger(number) || number < 1) {
    return {
      error: `${type.frequencyField} must be a whole number of days greater than 0${
        type.required ? "" : ", or null"
      }`,
    };
  }

  return { value: number };
}

function parseCareType(value) {
  if (value === undefined || value === "all") {
    return { keys: CARE_KEYS };
  }

  if (!CARE_TYPES[value]) {
    return { error: `Invalid type. Allowed: ${CARE_KEYS.join(", ")}, all` };
  }

  return { keys: [value] };
}

// CREATE - Add a new plant
app.post("/plants", (req, res) => {
  const { name, species, wateringFrequencyDays, fertilizingFrequencyDays } = req.body;

  if (!name || wateringFrequencyDays === undefined) {
    return res.status(400).json({ error: "name and wateringFrequencyDays are required" });
  }

  const watering = parseFrequency(wateringFrequencyDays, CARE_TYPES.water);
  if (watering.error) {
    return res.status(400).json({ error: watering.error });
  }

  const fertilizing =
    fertilizingFrequencyDays === undefined
      ? { value: null }
      : parseFrequency(fertilizingFrequencyDays, CARE_TYPES.fertilize);
  if (fertilizing.error) {
    return res.status(400).json({ error: fertilizing.error });
  }

  const plant = {
    id: uuidv4(),
    name,
    species: species || "Unknown",
    wateringFrequencyDays: watering.value,
    fertilizingFrequencyDays: fertilizing.value,
    lastWateredAt: null,
    lastFertilizedAt: null,
    createdAt: new Date().toISOString(),
  };

  insertPlant.run(
    plant.id,
    plant.name,
    plant.species,
    plant.wateringFrequencyDays,
    plant.fertilizingFrequencyDays,
    plant.lastWateredAt,
    plant.lastFertilizedAt,
    plant.createdAt
  );
  res.status(201).json(plant);
});

const SORT_COLUMNS = {
  name: "name",
  createdAt: "created_at",
  lastWateredAt: "last_watered_at",
  lastFertilizedAt: "last_fertilized_at",
  wateringFrequencyDays: "watering_frequency_days",
  fertilizingFrequencyDays: "fertilizing_frequency_days",
};

// READ - Get all plants (?species=, ?needsWatering=, ?needsFertilizing=, ?sortBy=, ?order=)
app.get("/plants", (req, res) => {
  const { species, needsWatering, needsFertilizing, sortBy, order } = req.query;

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
  let plants = rows.map((row) => addCareStatus(formatPlant(row)));

  if (needsWatering !== undefined) {
    const want = needsWatering === "true";
    plants = plants.filter((p) => p.care.water.due === want);
  }

  if (needsFertilizing !== undefined) {
    const want = needsFertilizing === "true";
    plants = plants.filter((p) => p.care.fertilize.due === want);
  }

  res.json(plants);
});

// READ - Care tasks due within the next N days (default 3), optionally ?type=
app.get("/plants/upcoming", (req, res) => {
  const days = req.query.days !== undefined ? Number(req.query.days) : 3;

  if (!Number.isFinite(days) || days < 0) {
    return res.status(400).json({ error: "days must be a non-negative number" });
  }

  const type = parseCareType(req.query.type);
  if (type.error) {
    return res.status(400).json({ error: type.error });
  }

  const tasks = [];

  for (const plant of allPlantsWithStatus()) {
    for (const key of type.keys) {
      const status = plant.care[key];
      if (status.tracked && status.daysUntilDue <= days) {
        tasks.push({ type: key, daysUntilDue: status.daysUntilDue, plant });
      }
    }
  }

  tasks.sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  res.json({ days, type: req.query.type || "all", count: tasks.length, tasks });
});

// Do one kind of care for every plant currently due for it
for (const type of Object.values(CARE_TYPES)) {
  app.post(`/plants/${type.route}-all`, (req, res) => {
    const due = allPlantsWithStatus().filter((p) => p.care[type.key].due);
    const now = new Date().toISOString();

    if (due.length > 0) {
      type.record(due.map((p) => p.id), now);
    }

    res.json({
      type: type.key,
      count: due.length,
      occurredAt: due.length > 0 ? now : null,
      plants: due.map((p) => ({ id: p.id, name: p.name })),
    });
  });
}

// READ - Get a single plant by ID
app.get("/plants/:id", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  res.json(addCareStatus(formatPlant(row)));
});

// UPDATE - Update a plant's details
app.put("/plants/:id", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  const { name, species, wateringFrequencyDays, fertilizingFrequencyDays } = req.body;

  let updatedWatering = row.watering_frequency_days;
  if (wateringFrequencyDays !== undefined) {
    const parsed = parseFrequency(wateringFrequencyDays, CARE_TYPES.water);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    updatedWatering = parsed.value;
  }

  let updatedFertilizing = row.fertilizing_frequency_days;
  if (fertilizingFrequencyDays !== undefined) {
    const parsed = parseFrequency(fertilizingFrequencyDays, CARE_TYPES.fertilize);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    updatedFertilizing = parsed.value;
  }

  db.prepare(`
    UPDATE plants
    SET name = ?, species = ?, watering_frequency_days = ?, fertilizing_frequency_days = ?
    WHERE id = ?
  `).run(
    name || row.name,
    species || row.species,
    updatedWatering,
    updatedFertilizing,
    req.params.id
  );

  res.json(formatPlant(selectPlantById.get(req.params.id)));
});

// Water or fertilize a single plant
for (const type of Object.values(CARE_TYPES)) {
  app.post(`/plants/:id/${type.route}`, (req, res) => {
    const row = selectPlantById.get(req.params.id);

    if (!row) {
      return res.status(404).json({ error: "Plant not found" });
    }

    const now = new Date().toISOString();
    type.record([req.params.id], now);

    const plant = addCareStatus(formatPlant(selectPlantById.get(req.params.id)));
    res.json({ message: `${plant.name} has been ${type.pastTense}!`, plant });
  });
}

// READ - Get a plant's care history (?type=water|fertilize|all)
app.get("/plants/:id/history", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  const type = parseCareType(req.query.type);
  if (type.error) {
    return res.status(400).json({ error: type.error });
  }

  const events =
    type.keys.length === 1
      ? selectCareEventsByType.all(req.params.id, type.keys[0])
      : selectCareEvents.all(req.params.id);

  const history = events.map((e) => ({
    id: e.id,
    type: e.type,
    occurredAt: e.occurred_at,
  }));

  res.json({
    plantId: req.params.id,
    type: req.query.type || "all",
    count: history.length,
    history,
  });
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
  const plants = allPlantsWithStatus();

  const countsByType = db
    .prepare("SELECT type, COUNT(*) AS n FROM care_events GROUP BY type")
    .all();

  const topByType = db.prepare(`
    SELECT p.id, p.name, COUNT(c.id) AS care_count
    FROM plants p
    JOIN care_events c ON c.plant_id = p.id
    WHERE c.type = ?
    GROUP BY p.id
    ORDER BY care_count DESC, p.name ASC
    LIMIT 1
  `);

  const care = {};
  for (const key of CARE_KEYS) {
    const top = topByType.get(key);
    care[key] = {
      tracking: plants.filter((p) => p.care[key].tracked).length,
      due: plants.filter((p) => p.care[key].due).length,
      totalEvents: countsByType.find((c) => c.type === key)?.n ?? 0,
      mostCaredFor: top ? { id: top.id, name: top.name, count: top.care_count } : null,
    };
  }

  res.json({
    totalPlants: plants.length,
    // Kept flat for existing clients; `care` covers every type.
    plantsNeedingWater: care.water.due,
    totalWaterings: care.water.totalEvents,
    mostWateredPlant: care.water.mostCaredFor
      ? {
          id: care.water.mostCaredFor.id,
          name: care.water.mostCaredFor.name,
          wateringCount: care.water.mostCaredFor.count,
        }
      : null,
    care,
  });
});

app.listen(PORT, () => {
  console.log(`Plant Watering Tracker running at http://localhost:${PORT}`);
});

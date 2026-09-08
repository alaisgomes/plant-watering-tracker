const path = require("path");
const express = require("express");
const { v4: uuidv4 } = require("uuid");
const {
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
} = require("./queries");

const app = express();
const router = express.Router();
const PORT = 3000;
const CLIENT_DIST = path.join(__dirname, "client", "dist");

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

// Each care type records through its own transaction, built over the
// "last done" column it owns.
for (const type of Object.values(CARE_TYPES)) {
  type.record = buildCareRecorder(type.key, type.lastColumn);
  type.undo = buildCareEventRemover(type.key, type.lastColumn);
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
router.post("/plants", (req, res) => {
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

// READ - Get all plants (?species=, ?needsWatering=, ?needsFertilizing=, ?sortBy=, ?order=)
router.get("/plants", (req, res) => {
  const { species, needsWatering, needsFertilizing, sortBy, order } = req.query;

  if (sortBy && !SORT_COLUMNS[sortBy]) {
    return res.status(400).json({
      error: `Invalid sortBy. Allowed: ${Object.keys(SORT_COLUMNS).join(", ")}`,
    });
  }

  let plants = listPlants({ species, sortBy, order }).map((row) =>
    addCareStatus(formatPlant(row))
  );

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
router.get("/plants/upcoming", (req, res) => {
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
  router.post(`/plants/${type.route}-all`, (req, res) => {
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
router.get("/plants/:id", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  res.json(addCareStatus(formatPlant(row)));
});

// UPDATE - Update a plant's details
router.put("/plants/:id", (req, res) => {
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

  updatePlantDetails.run(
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
  router.post(`/plants/:id/${type.route}`, (req, res) => {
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
router.get("/plants/:id/history", (req, res) => {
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

// DELETE - Undo one logged care event
router.delete("/plants/:id/history/:eventId", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  const event = selectCareEventById.get(req.params.eventId);

  // Scope the lookup to this plant so an id from another plant's history
  // reads as missing rather than deleting someone else's event.
  if (!event || event.plant_id !== req.params.id) {
    return res.status(404).json({ error: "Care event not found" });
  }

  const type = CARE_TYPES[event.type];

  if (!type) {
    return res.status(409).json({
      error: `Cannot undo an event of unknown type "${event.type}"`,
    });
  }

  type.undo(event.id, event.plant_id);

  const plant = addCareStatus(formatPlant(selectPlantById.get(req.params.id)));

  res.json({
    message: `Undid ${type.label} of ${plant.name} logged at ${event.occurred_at}`,
    event: { id: event.id, type: event.type, occurredAt: event.occurred_at },
    plant,
  });
});

// DELETE - Remove a plant
router.delete("/plants/:id", (req, res) => {
  const row = selectPlantById.get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: "Plant not found" });
  }

  deletePlantById.run(req.params.id);
  const plant = formatPlant(row);
  res.json({ message: `${plant.name} removed`, plant });
});

// READ - Aggregate stats across all plants
router.get("/stats", (req, res) => {
  const plants = allPlantsWithStatus();

  const countsByType = countCareEventsByType.all();

  const care = {};
  for (const key of CARE_KEYS) {
    const top = selectMostCaredFor.get(key);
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

// Calendar helpers. Due dates are whole days, so compare and format in UTC.
function toIsoDate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, n) {
  const copy = new Date(date);
  copy.setUTCDate(copy.getUTCDate() + n);
  return copy;
}

const MAX_SCHEDULE_DAYS = 365;

// READ - Upcoming care calendar (?days=, ?type=water|fertilize|all)
router.get("/schedule", (req, res) => {
  const days = req.query.days === undefined ? 7 : Number(req.query.days);

  if (!Number.isInteger(days) || days < 1 || days > MAX_SCHEDULE_DAYS) {
    return res
      .status(400)
      .json({ error: `days must be a whole number between 1 and ${MAX_SCHEDULE_DAYS}` });
  }

  const type = parseCareType(req.query.type);
  if (type.error) {
    return res.status(400).json({ error: type.error });
  }

  const today = new Date();
  const overdue = [];
  const byDate = new Map();
  let beyondWindow = 0;

  for (let i = 0; i < days; i++) {
    byDate.set(toIsoDate(addDays(today, i)), []);
  }

  for (const plant of allPlantsWithStatus()) {
    for (const key of type.keys) {
      const status = plant.care[key];

      if (!status.tracked) {
        continue;
      }

      const task = { plantId: plant.id, name: plant.name, species: plant.species, type: key };
      const dueOn = toIsoDate(addDays(today, status.daysUntilDue));

      if (status.daysUntilDue < 0) {
        overdue.push({ ...task, dueOn, daysOverdue: -status.daysUntilDue });
      } else if (byDate.has(dueOn)) {
        byDate.get(dueOn).push(task);
      } else {
        beyondWindow++;
      }
    }
  }

  overdue.sort((a, b) => b.daysOverdue - a.daysOverdue || a.name.localeCompare(b.name));

  const schedule = [...byDate].map(([date, tasks]) => ({
    date,
    tasks: tasks.sort((a, b) => a.name.localeCompare(b.name) || a.type.localeCompare(b.type)),
  }));

  res.json({
    days,
    type: req.query.type || "all",
    from: schedule[0].date,
    to: schedule[schedule.length - 1].date,
    overdueCount: overdue.length,
    upcomingCount: schedule.reduce((n, day) => n + day.tasks.length, 0),
    beyondWindow,
    overdue,
    schedule,
  });
});

// The API answers under /api so the root path is free for the UI. An
// unmatched /api request must 404 as JSON rather than fall through to the
// SPA fallback below and return HTML to a fetch() call.
app.use("/api", router);
app.use("/api", (req, res) => {
  res.status(404).json({ error: `Unknown endpoint: ${req.method} ${req.originalUrl}` });
});

// The built React client. Express 5 rejects a bare "*" path. The braces
// make the splat optional, which is what lets it match "/" as well as any
// deeper client-side route; a plain "/*splat" 404s on the root.
app.use(express.static(CLIENT_DIST));
app.get("/{*splat}", (req, res) => {
  res.sendFile(path.join(CLIENT_DIST, "index.html"), (err) => {
    if (err) {
      res.status(503).json({
        error: "UI not built. Run `npm run build`, or `npm run dev` for the dev server.",
      });
    }
  });
});

app.listen(PORT, () => {
  console.log(`Plant Watering Tracker running at http://localhost:${PORT}`);
});

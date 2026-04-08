const express = require("express");
const { v4: uuidv4 } = require("uuid");

const app = express();
const PORT = 3000;

app.use(express.json());

// In-memory storage
const plants = [];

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

  plants.push(plant);
  res.status(201).json(plant);
});

// READ - Get all plants
app.get("/plants", (req, res) => {
  const plantsWithStatus = plants.map((plant) => ({
    ...plant,
    daysSinceWatered: plant.lastWateredAt
      ? Math.floor((Date.now() - new Date(plant.lastWateredAt)) / (1000 * 60 * 60 * 24))
      : null,
    needsWatering: plant.lastWateredAt
      ? Math.floor((Date.now() - new Date(plant.lastWateredAt)) / (1000 * 60 * 60 * 24)) >= plant.wateringFrequencyDays
      : true,
  }));

  res.json(plantsWithStatus);
});

// READ - Get a single plant by ID
app.get("/plants/:id", (req, res) => {
  const plant = plants.find((p) => p.id === req.params.id);

  if (!plant) {
    return res.status(404).json({ error: "Plant not found" });
  }

  const daysSinceWatered = plant.lastWateredAt
    ? Math.floor((Date.now() - new Date(plant.lastWateredAt)) / (1000 * 60 * 60 * 24))
    : null;

  res.json({
    ...plant,
    daysSinceWatered,
    needsWatering: daysSinceWatered === null || daysSinceWatered >= plant.wateringFrequencyDays,
  });
});

// UPDATE - Update a plant's details
app.put("/plants/:id", (req, res) => {
  const index = plants.findIndex((p) => p.id === req.params.id);

  if (index === -1) {
    return res.status(404).json({ error: "Plant not found" });
  }

  const { name, species, wateringFrequencyDays } = req.body;

  if (name) plants[index].name = name;
  if (species) plants[index].species = species;
  if (wateringFrequencyDays) plants[index].wateringFrequencyDays = wateringFrequencyDays;

  res.json(plants[index]);
});

// Water a plant
app.post("/plants/:id/water", (req, res) => {
  const plant = plants.find((p) => p.id === req.params.id);

  if (!plant) {
    return res.status(404).json({ error: "Plant not found" });
  }

  plant.lastWateredAt = new Date().toISOString();
  res.json({ message: `${plant.name} has been watered!`, plant });
});

// DELETE - Remove a plant
app.delete("/plants/:id", (req, res) => {
  const index = plants.findIndex((p) => p.id === req.params.id);

  if (index === -1) {
    return res.status(404).json({ error: "Plant not found" });
  }

  const removed = plants.splice(index, 1)[0];
  res.json({ message: `${removed.name} removed`, plant: removed });
});

app.listen(PORT, () => {
  console.log(`Plant Watering Tracker running at http://localhost:${PORT}`);
});
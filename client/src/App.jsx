import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";
import StatsBar from "./components/StatsBar.jsx";
import PlantCard from "./components/PlantCard.jsx";
import PlantForm from "./components/PlantForm.jsx";
import Schedule from "./components/Schedule.jsx";

const SORTS = [
  { value: "", label: "Default order" },
  { value: "name", label: "Name" },
  { value: "createdAt", label: "Date added" },
  { value: "lastWateredAt", label: "Last watered" },
  { value: "wateringFrequencyDays", label: "Watering interval" },
];

export default function App() {
  const [tab, setTab] = useState("plants");
  const [plants, setPlants] = useState([]);
  const [stats, setStats] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [days, setDays] = useState(7);

  const [species, setSpecies] = useState("");
  const [dueOnly, setDueOnly] = useState(false);
  const [sortBy, setSortBy] = useState("");
  const [order, setOrder] = useState("asc");

  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(undefined);

  // One refresh for everything on screen. Filtering and sorting run on the
  // server so the UI keeps a single source of truth.
  const refresh = useCallback(async () => {
    try {
      const [list, s, sched] = await Promise.all([
        api.listPlants({
          species,
          needsWatering: dueOnly ? "true" : undefined,
          sortBy: sortBy || undefined,
          order: sortBy ? order : undefined,
        }),
        api.stats(),
        api.schedule(days),
      ]);
      setPlants(list);
      setStats(s);
      setSchedule(sched);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [species, dueOnly, sortBy, order, days]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function bulk(type) {
    try {
      const result = await api.careAll(type);
      await refresh();
      if (result.count === 0) setError(`Nothing needed ${type === "water" ? "water" : "feeding"}.`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="wrap">
      <header>
        <h1>Plant Watering Tracker</h1>
        <p>Keep every plant on schedule.</p>
      </header>

      <StatsBar stats={stats} />

      <nav className="tabs">
        <button className={tab === "plants" ? "on" : ""} onClick={() => setTab("plants")}>
          Plants
        </button>
        <button className={tab === "schedule" ? "on" : ""} onClick={() => setTab("schedule")}>
          Schedule
        </button>
      </nav>

      {error && (
        <div className="notice error">
          {error} <button className="link" onClick={() => setError(null)}>dismiss</button>
        </div>
      )}

      {tab === "plants" && (
        <>
          <div className="toolbar">
            <input
              className="grow"
              placeholder="Search species..."
              value={species}
              onChange={(e) => setSpecies(e.target.value)}
            />
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={{ width: "auto" }}>
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            <button
              disabled={!sortBy}
              onClick={() => setOrder((o) => (o === "asc" ? "desc" : "asc"))}
              title="Toggle sort direction"
            >
              {order === "asc" ? "ascending" : "descending"}
            </button>
            <label className="row" style={{ margin: 0, whiteSpace: "nowrap" }}>
              <input
                type="checkbox"
                checked={dueOnly}
                onChange={(e) => setDueOnly(e.target.checked)}
                style={{ width: "auto" }}
              />
              needs water
            </label>
          </div>

          <div className="toolbar">
            <button className="primary" onClick={() => setEditing(null)}>Add plant</button>
            <div className="spacer" />
            <button onClick={() => bulk("water")}>Water all due</button>
            <button onClick={() => bulk("fertilize")}>Feed all due</button>
          </div>

          {loading ? (
            <div className="empty-state">Loading...</div>
          ) : plants.length === 0 ? (
            <div className="empty-state">
              No plants match. Add one to get started.
            </div>
          ) : (
            <div className="grid">
              {plants.map((p) => (
                <PlantCard
                  key={p.id}
                  plant={p}
                  onChanged={refresh}
                  onEdit={setEditing}
                  onError={setError}
                />
              ))}
            </div>
          )}
        </>
      )}

      {tab === "schedule" && <Schedule schedule={schedule} days={days} onDays={setDays} />}

      {editing !== undefined && (
        <PlantForm
          plant={editing}
          onClose={() => setEditing(undefined)}
          onSubmit={async (payload) => {
            if (editing) await api.updatePlant(editing.id, payload);
            else await api.createPlant(payload);
            await refresh();
          }}
        />
      )}
    </div>
  );
}

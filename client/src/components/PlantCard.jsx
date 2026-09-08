import { useState } from "react";
import { api } from "../api.js";

const CARE = [
  { key: "water", verb: "Water", noun: "Watering" },
  { key: "fertilize", verb: "Feed", noun: "Feeding" },
];

function dueLabel(status) {
  if (!status.tracked) return { text: "not tracked", cls: "badge off" };
  if (status.lastAt === null) return { text: "never done", cls: "badge due" };
  if (status.daysUntilDue < 0) {
    const n = -status.daysUntilDue;
    return { text: `${n} day${n === 1 ? "" : "s"} overdue`, cls: "badge late" };
  }
  if (status.daysUntilDue === 0) return { text: "due today", cls: "badge due" };
  return { text: `in ${status.daysUntilDue} days`, cls: "badge" };
}

export default function PlantCard({ plant, onChanged, onEdit, onError }) {
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);

  // Wraps every mutation so a failed request surfaces instead of leaving the
  // card showing stale state.
  async function run(fn) {
    setBusy(true);
    try {
      await fn();
      if (history) setHistory(await api.history(plant.id));
      await onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleHistory() {
    if (history) return setHistory(null);
    try {
      setHistory(await api.history(plant.id));
    } catch (err) {
      onError(err.message);
    }
  }

  const needsSomething = plant.care.water.due || plant.care.fertilize.due;

  return (
    <div className={needsSomething ? "card due" : "card"}>
      <div className="row between">
        <div>
          <h3>{plant.name}</h3>
          <div className="species">{plant.species}</div>
        </div>
        <div className="row">
          <button className="link" onClick={() => onEdit(plant)}>edit</button>
          <button
            className="link danger"
            disabled={busy}
            onClick={() => {
              if (confirm(`Remove ${plant.name}?`)) run(() => api.deletePlant(plant.id));
            }}
          >
            remove
          </button>
        </div>
      </div>

      {CARE.map(({ key, verb, noun }) => {
        const status = plant.care[key];
        const label = dueLabel(status);
        return (
          <div className="care-line" key={key}>
            <span>
              {noun} <span className={label.cls}>{label.text}</span>
            </span>
            <button
              className="sm"
              disabled={busy}
              onClick={() => run(() => api.care(plant.id, key))}
            >
              {verb}
            </button>
          </div>
        );
      })}

      <div className="row" style={{ marginTop: 10 }}>
        <button className="link" onClick={toggleHistory}>
          {history ? "hide history" : "history"}
        </button>
      </div>

      {history && (
        <div className="history">
          {history.count === 0 && <div className="species">No care logged yet.</div>}
          <ul>
            {history.history.map((e) => (
              <li key={e.id}>
                <span>
                  {e.type === "water" ? "Watered" : "Fertilized"}{" "}
                  <span className="when">{new Date(e.occurredAt).toLocaleString()}</span>
                </span>
                <button
                  className="sm danger"
                  disabled={busy}
                  title="Undo this entry and roll the due date back"
                  onClick={() => run(() => api.undoCare(plant.id, e.id))}
                >
                  undo
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

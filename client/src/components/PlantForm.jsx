import { useEffect, useRef, useState } from "react";

// Add and edit share this dialog. `plant` null means create.
export default function PlantForm({ plant, onSubmit, onClose }) {
  const ref = useRef(null);
  const [form, setForm] = useState({
    name: "",
    species: "",
    wateringFrequencyDays: 7,
    fertilizingFrequencyDays: "",
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm({
      name: plant?.name ?? "",
      species: plant?.species ?? "",
      wateringFrequencyDays: plant?.wateringFrequencyDays ?? 7,
      fertilizingFrequencyDays: plant?.fertilizingFrequencyDays ?? "",
    });
    setError(null);
    ref.current?.showModal();
  }, [plant]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    // An empty fertilizing field means "not tracked", which the API takes as
    // null. Sending "" would fail its whole-number check.
    const payload = {
      name: form.name.trim(),
      species: form.species.trim() || undefined,
      wateringFrequencyDays: Number(form.wateringFrequencyDays),
      fertilizingFrequencyDays:
        form.fertilizingFrequencyDays === "" ? null : Number(form.fertilizingFrequencyDays),
    };

    try {
      await onSubmit(payload);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} onClose={onClose}>
      <h3>{plant ? `Edit ${plant.name}` : "Add a plant"}</h3>
      <form onSubmit={submit}>
        <label>
          Name
          <input value={form.name} onChange={set("name")} required autoFocus />
        </label>
        <label>
          Species
          <input value={form.species} onChange={set("species")} placeholder="Unknown" />
        </label>
        <label>
          Water every (days)
          <input
            type="number"
            min="1"
            value={form.wateringFrequencyDays}
            onChange={set("wateringFrequencyDays")}
            required
          />
        </label>
        <label>
          Fertilize every (days) - leave blank to skip
          <input
            type="number"
            min="1"
            value={form.fertilizingFrequencyDays}
            onChange={set("fertilizingFrequencyDays")}
            placeholder="not tracked"
          />
        </label>

        {error && <div className="notice error">{error}</div>}

        <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Saving..." : plant ? "Save" : "Add plant"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

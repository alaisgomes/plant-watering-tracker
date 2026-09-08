// Thin wrapper over the Express API. Every route lives under /api; the Vite
// dev server proxies that prefix to :3000, and in production index.js serves
// this bundle from the same origin, so relative paths work in both.

async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    ...options,
  });

  const text = await res.text();
  const body = text ? JSON.parse(text) : null;

  if (!res.ok) {
    throw new Error(body?.error || `Request failed (${res.status})`);
  }

  return body;
}

function query(params) {
  const search = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== "" && v !== undefined && v !== null)
  ).toString();
  return search ? `?${search}` : "";
}

export const api = {
  listPlants: (filters = {}) => request(`/plants${query(filters)}`),
  getPlant: (id) => request(`/plants/${id}`),
  createPlant: (plant) => request("/plants", { method: "POST", body: JSON.stringify(plant) }),
  updatePlant: (id, patch) =>
    request(`/plants/${id}`, { method: "PUT", body: JSON.stringify(patch) }),
  deletePlant: (id) => request(`/plants/${id}`, { method: "DELETE" }),

  care: (id, type) => request(`/plants/${id}/${type}`, { method: "POST" }),
  careAll: (type) => request(`/plants/${type}-all`, { method: "POST" }),

  history: (id, type) => request(`/plants/${id}/history${query({ type })}`),
  undoCare: (id, eventId) =>
    request(`/plants/${id}/history/${eventId}`, { method: "DELETE" }),

  stats: () => request("/stats"),
  schedule: (days) => request(`/schedule${query({ days })}`),
};

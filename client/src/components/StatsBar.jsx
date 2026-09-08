export default function StatsBar({ stats }) {
  if (!stats) return null;

  const tiles = [
    { k: "Plants", n: stats.totalPlants },
    { k: "Need water", n: stats.care.water.due, alert: stats.care.water.due > 0 },
    { k: "Need feeding", n: stats.care.fertilize.due, alert: stats.care.fertilize.due > 0 },
    { k: "Waterings logged", n: stats.care.water.totalEvents },
  ];

  return (
    <div className="stats">
      {tiles.map((t) => (
        <div key={t.k} className={t.alert ? "stat alert" : "stat"}>
          <div className="n">{t.n}</div>
          <div className="k">{t.k}</div>
        </div>
      ))}
    </div>
  );
}

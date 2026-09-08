const DAY_FMT = { weekday: "short", month: "short", day: "numeric" };

function Task({ task }) {
  return (
    <div className="row between" style={{ padding: "3px 0" }}>
      <span>{task.name}</span>
      <span className={task.type === "water" ? "badge" : "badge off"}>
        {task.type === "water" ? "water" : "fertilize"}
      </span>
    </div>
  );
}

export default function Schedule({ schedule, days, onDays }) {
  if (!schedule) return null;

  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <div className="toolbar">
        <label style={{ margin: 0 }}>
          Window
          <select value={days} onChange={(e) => onDays(Number(e.target.value))}>
            {[7, 14, 30, 60].map((d) => (
              <option key={d} value={d}>next {d} days</option>
            ))}
          </select>
        </label>
        <div className="spacer" />
        <span className="species">
          {schedule.overdueCount} overdue, {schedule.upcomingCount} upcoming,{" "}
          {schedule.beyondWindow} later
        </span>
      </div>

      {schedule.overdue.length > 0 && (
        <div className="day" style={{ borderLeft: "3px solid var(--red)" }}>
          <h4 style={{ color: "var(--red)" }}>Overdue</h4>
          {schedule.overdue.map((t) => (
            <div className="row between" key={`${t.plantId}-${t.type}`} style={{ padding: "3px 0" }}>
              <span>{t.name}</span>
              <span className="badge late">
                {t.type}, {t.daysOverdue} day{t.daysOverdue === 1 ? "" : "s"} late
              </span>
            </div>
          ))}
        </div>
      )}

      {schedule.schedule.map((day) => (
        <div className={day.tasks.length ? "day" : "day empty"} key={day.date}>
          <h4 className={day.date === today ? "today" : undefined}>
            {day.date === today ? "Today, " : ""}
            {new Date(`${day.date}T12:00:00Z`).toLocaleDateString(undefined, DAY_FMT)}
          </h4>
          {day.tasks.length === 0 ? (
            <div className="species">Nothing due.</div>
          ) : (
            day.tasks.map((t) => <Task key={`${t.plantId}-${t.type}`} task={t} />)
          )}
        </div>
      ))}
    </>
  );
}

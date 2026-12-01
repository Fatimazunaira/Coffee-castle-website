import { TRACKER_STEPS, formatTime, formatWhen, statusHint, timeOfStatus } from "../../orderStatus";

// Received -> Preparing -> Ready -> Completed. Cancelled orders get their own banner instead,
// so a cancelled order never looks like it is "in progress".
function OrderTracker({ order }) {
  if (order.status === "cancelled") {
    const history = Array.isArray(order.status_history) ? order.status_history : [];
    const entry = [...history].reverse().find((h) => h.status === "cancelled");
    return (
      <div className="cancelled-banner">
        <span className="cancelled-mark" aria-hidden="true">
          ✕
        </span>
        <div>
          <strong>This order was cancelled</strong>
          <span className="tracker-time">{formatWhen(entry ? entry.at : order.status_updated_at)}</span>
          {entry && entry.note && <span className="cancel-reason">Reason: {entry.note}</span>}
        </div>
      </div>
    );
  }

  const index = TRACKER_STEPS.findIndex((step) => step.status === order.status);

  return (
    <div className="tracker-wrap">
      <ol className="tracker" aria-label="Order progress">
        {TRACKER_STEPS.map((step, i) => {
          // The last step ("Completed") is shown as finished once it is reached.
          const state =
            i < index || (i === index && order.status === "completed")
              ? "done"
              : i === index
                ? "current"
                : "upcoming";
          const at = state === "upcoming" ? null : timeOfStatus(order, step.status);
          return (
            <li key={step.status} className={`tracker-step ${state}`} aria-current={state === "current" ? "step" : undefined}>
              <span className="tracker-dot" aria-hidden="true">
                {state === "done" ? "✓" : i + 1}
              </span>
              <span className="tracker-label">
                {step.label}
                <span className="visually-hidden">
                  {state === "done" ? " (done)" : state === "current" ? " (current step)" : " (not yet)"}
                </span>
              </span>
              <span className="tracker-time">{at ? formatTime(at) : "\u00a0"}</span>
            </li>
          );
        })}
      </ol>
      <p className="tracker-hint">{statusHint(order)}</p>
    </div>
  );
}

export default OrderTracker;

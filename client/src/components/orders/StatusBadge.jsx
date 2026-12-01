import { statusLabel } from "../../orderStatus";

// The coloured pill for an order status (used by guests and admins).
function StatusBadge({ status }) {
  return <span className={`status-badge status-${status}`}>{statusLabel(status)}</span>;
}

export default StatusBadge;

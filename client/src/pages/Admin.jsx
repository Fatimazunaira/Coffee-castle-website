import { useContext, useState } from "react";
import { Navigate } from "react-router-dom";
import { AuthContext } from "../context/AuthContext";
import PromoEditor from "../components/admin/PromoEditor";
import CustomersPanel from "../components/admin/CustomersPanel";
import TablesPanel from "../components/admin/TablesPanel";
import MenuPanel from "../components/admin/MenuPanel";
import OrdersPanel from "../components/admin/OrdersPanel";
import { useOrderAlerts } from "../components/admin/useOrderAlerts";

// The tabs of the admin panel
const tabs = [
  { id: "orders", label: "ORDERS" },
  { id: "customers", label: "CUSTOMERS" },
  { id: "tables", label: "TABLES" },
  { id: "menu", label: "MENU" },
  { id: "promo", label: "PROMO BANNER" },
];

// The admin page (/admin). Only admins may see it.
// (This only hides the page. The real protection is on the server, which
// refuses every /api/admin request that does not come from an admin.)
function Admin() {
  const { user, loading } = useContext(AuthContext);
  const [active, setActive] = useState("orders");
  const isAdmin = Boolean(user && user.role === "admin");
  // New-order alerts live here so the badge keeps working on every tab. While the ORDERS tab is
  // open it feeds the alerts itself, so this page only polls on the other tabs.
  const alerts = useOrderAlerts({ poll: isAdmin && active !== "orders" });

  if (loading) return null;
  if (!user) return <Navigate to="/login" state={{ from: "/admin" }} replace />;
  if (user.role !== "admin") return <Navigate to="/" replace />;

  let panel;
  if (active === "orders") panel = <OrdersPanel alerts={alerts} />;
  else if (active === "customers") panel = <CustomersPanel />;
  else if (active === "tables") panel = <TablesPanel />;
  else if (active === "menu") panel = <MenuPanel />;
  else panel = <PromoEditor />;

  return (
    <section className="admin-page">
      <div className="page-heading">
        <span className="page-script">Café</span>
        <h1>Admin</h1>
      </div>

      <div className="tab-row" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={tab.id === active}
            className={tab.id === active ? "tab-btn active" : "tab-btn"}
            onClick={() => setActive(tab.id)}
          >
            {tab.label}
            {tab.id === "orders" && alerts.newCount > 0 && (
              <>
                {" "}
                <span className="new-tag" aria-label={`${alerts.newCount} new orders`}>
                  {alerts.newCount}
                </span>
              </>
            )}
          </button>
        ))}
      </div>

      {/* key makes the panel load fresh data every time you switch tabs */}
      <div key={active}>{panel}</div>
    </section>
  );
}

export default Admin;

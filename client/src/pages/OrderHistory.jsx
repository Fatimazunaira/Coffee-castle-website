import { useState, useEffect } from "react";

// Set this to false when your teammate gives you the real server route
const USE_FAKE_DATA = true;

// Only used when USE_FAKE_DATA is false. CHANGE these to match the server.
const API_URL = "http://localhost:5000";
const TOKEN_KEY = "token";

// Fake orders, just so the page has something to show
const fakeOrders = [
  {
    id: "1003",
    date: "2026-11-22",
    orderType: "dine-in",
    table: 4,
    status: "preparing",
    total: 1450,
    items: ["Caramel Latte x2", "Chocolate Brownie x1"],
  },
  {
    id: "1002",
    date: "2026-11-18",
    orderType: "takeaway",
    table: null,
    status: "completed",
    total: 820,
    items: ["Cold Coffee x1", "Club Sandwich x1"],
  },
  {
    id: "1001",
    date: "2026-11-10",
    orderType: "dine-in",
    table: 2,
    status: "completed",
    total: 2100,
    items: ["Cappuccino x3", "Cheesecake x2"],
  },
];

function OrderHistory() {
  const [orders, setOrders] = useState([]);
  const [message, setMessage] = useState("Loading your orders...");

  useEffect(() => {
    async function loadOrders() {
      // Use the fake list
      if (USE_FAKE_DATA) {
        setOrders(fakeOrders);
        return;
      }

      // Use the real server
      try {
        const token = localStorage.getItem(TOKEN_KEY);

        if (!token) {
          setMessage("Please log in to see your orders.");
          return;
        }

        const response = await fetch(API_URL + "/api/orders/mine", {
          headers: { Authorization: "Bearer " + token },
        });

        if (!response.ok) {
          setMessage("Could not load your orders.");
          return;
        }

        const data = await response.json();

        if (data.length === 0) {
          setMessage("You have no orders yet.");
          return;
        }

        setOrders(data);
      } catch (error) {
        setMessage("Server is not reachable. Is it running?");
      }
    }

    loadOrders();
  }, []);

  if (orders.length === 0) {
    return (
      <div className="history-page">
        <p className="history-message">{message}</p>
      </div>
    );
  }

  return (
    <div className="history-page">
      <p className="history-small">YOUR ORDERS</p>
      <h1 className="history-title">Order History</h1>

      {orders.map(function (order) {
        return (
          <div key={order.id} className="order-card">
            <div className="order-top">
              <div>
                <p className="order-number">Order #{order.id}</p>
                <p className="order-date">{order.date}</p>
              </div>
              <span className={"order-status " + order.status}>{order.status}</span>
            </div>

            <p className="order-info">
              {order.orderType}
              {order.table && " · Table " + order.table}
            </p>

            <ul className="order-items">
              {order.items.map(function (item, index) {
                return <li key={index}>{item}</li>;
              })}
            </ul>

            <p className="order-total">Total: Rs. {order.total}</p>
          </div>
        );
      })}
    </div>
  );
}

export default OrderHistory;
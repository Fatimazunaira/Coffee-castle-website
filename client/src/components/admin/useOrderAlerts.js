import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { usePolling } from "../../usePolling";

// New-order alerts for the whole admin page (so they keep working on every tab).
//  - `newCount`: how many orders are waiting to be accepted (shown as a badge on the ORDERS tab)
//  - `latest`: the order numbers that just arrived since the admin last looked
//  - optional sound and browser notifications, both OFF until the admin switches them on
// The first reading only sets the baseline: orders that were already waiting never alert.
// Each order alerts once per session, however often the page polls.

const SETTINGS_KEY = "cc_admin_alerts";

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return { sound: saved.sound === true, browser: saved.browser === true };
  } catch {
    return { sound: false, browser: false };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // storage blocked: the choice just is not remembered
  }
}

let audio = null;
function beep() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    audio = audio || new Context();
    if (audio.state === "suspended") audio.resume();
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = "sine";
    tone.frequency.value = 880;
    volume.gain.value = 0.15;
    tone.connect(volume);
    volume.connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.25);
  } catch {
    // the browser blocked sound: nothing else to do
  }
}

function browserNotify(ids) {
  try {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const text = ids.length === 1 ? `Order #${ids[0]} is waiting.` : `${ids.length} new orders are waiting.`;
    new Notification("Coffee Castle: new order", { body: text, tag: "cc-new-order" });
  } catch {
    // notifications are optional
  }
}

export function useOrderAlerts({ poll }) {
  const [stats, setStats] = useState(null);
  const [latest, setLatest] = useState([]);
  const [settings, setSettings] = useState(loadSettings);
  const [permission, setPermission] = useState(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission
  );
  const seen = useRef(null); // null until the first reading
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  });

  // Called with every reply that carries `stats` and `new_order_ids` (summary or order list).
  const ingest = useCallback((payload) => {
    setStats(payload.stats);
    const ids = payload.new_order_ids || [];
    if (seen.current === null) {
      seen.current = new Set(ids);
      return;
    }
    const fresh = ids.filter((id) => !seen.current.has(id));
    if (fresh.length === 0) return;
    fresh.forEach((id) => seen.current.add(id));
    setLatest((prev) => [...new Set([...fresh, ...prev])].slice(0, 20));
    if (settingsRef.current.sound) beep();
    if (settingsRef.current.browser) browserNotify(fresh);
  }, []);

  // While the admin is on another tab this light request keeps the badge and alerts alive.
  usePolling(
    async () => {
      try {
        ingest(await api("/api/admin/orders/summary"));
      } catch {
        // offline for a moment: the next poll will try again
      }
    },
    12000,
    poll
  );

  function update(next) {
    setSettings(next);
    saveSettings(next);
  }

  function toggleSound() {
    const sound = !settings.sound;
    update({ ...settings, sound });
    if (sound) beep(); // a click is needed anyway: this lets the browser allow sound and gives a preview
  }

  async function toggleBrowser() {
    if (settings.browser) {
      update({ ...settings, browser: false });
      return;
    }
    if (typeof Notification === "undefined") return;
    const result = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    setPermission(result);
    if (result === "granted") update({ ...settings, browser: true });
  }

  const dismiss = useCallback(() => setLatest([]), []);

  return {
    newCount: stats ? stats.received : 0,
    latest,
    dismiss,
    ingest,
    settings,
    permission,
    toggleSound,
    toggleBrowser,
  };
}

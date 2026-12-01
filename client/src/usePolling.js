import { useEffect, useRef } from "react";

// Runs `task` now and then again `intervalMs` after each run FINISHES, so requests never overlap
// and a slow server is not hammered. While the browser tab is hidden nothing runs; when the tab
// comes back it refreshes at once. `restartKey` (for example a filter string) makes it run again
// immediately when it changes. The timer is always cleaned up on unmount: there is only ever one.
export function usePolling(task, intervalMs, enabled = true, restartKey = "") {
  const taskRef = useRef(task);
  useEffect(() => {
    taskRef.current = task;
  });

  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;
    let running = false;
    let timer = null;

    function schedule() {
      if (stopped || document.hidden) return;
      timer = setTimeout(tick, intervalMs);
    }

    async function tick() {
      timer = null;
      if (stopped || running) return;
      running = true;
      try {
        await taskRef.current();
      } catch {
        // the task reports its own errors
      }
      running = false;
      schedule();
    }

    function onVisibility() {
      if (document.hidden) {
        clearTimeout(timer);
        timer = null;
      } else if (!timer && !running) {
        tick();
      }
    }

    document.addEventListener("visibilitychange", onVisibility);
    tick();

    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs, enabled, restartKey]);
}

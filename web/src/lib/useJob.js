// Live job status + log lines over Server-Sent Events, with polling as a backup: some proxies and tunnels (such as
// the free Cloudflare demo link) hold the event stream back, and the page must still show the job and its result.
import { useEffect, useState } from 'react';

const MAX_LINES = 600;
const POLL_MS = 4000;

export function useJob(jobId) {
  const [job, setJob] = useState(null);
  const [logs, setLogs] = useState([]);
  // The agent trace: every tool call, approval, fallback and replan (entries update in place by id).
  const [trace, setTrace] = useState([]);
  const [connectionError, setConnectionError] = useState(null);

  useEffect(() => {
    setJob(null); // also when the job is cleared ("Start a new edit"), so the old result does not linger
    if (!jobId) return;
    setLogs([]);
    setTrace([]);
    setConnectionError(null);
    let stopped = false;
    let lastEvent = 0; // when the stream last delivered something

    // Plain request for the current state: right away, then whenever the stream has been quiet for a while.
    const poll = async () => {
      try {
        const res = await fetch(`/api/jobs/${jobId}`);
        if (stopped || !res.ok) return;
        const data = await res.json();
        if (!stopped) {
          setJob((prev) => (prev && prev.updatedAt > data.updatedAt ? prev : data));
          setConnectionError(null);
        }
      } catch {
        // offline for a moment; the next poll or the stream will catch up
      }
    };
    const loadTrace = async () => {
      try {
        const res = await fetch(`/api/jobs/${jobId}/trace`);
        if (!stopped && res.ok) setTrace(mergeTrace([], (await res.json()).entries || []));
      } catch {
        // the stream will bring new entries
      }
    };
    poll();
    loadTrace();
    let quietPolls = 0;
    const timer = setInterval(() => {
      if (Date.now() - lastEvent > POLL_MS) {
        poll();
        // Behind a proxy that holds the stream back, refresh the trace every few polls too.
        if (++quietPolls % 3 === 0) loadTrace();
      }
    }, POLL_MS);

    const es = new EventSource(`/api/jobs/${jobId}/events`);
    es.addEventListener('status', (e) => {
      lastEvent = Date.now();
      setJob(JSON.parse(e.data));
      setConnectionError(null);
    });
    es.addEventListener('trace', (e) => {
      lastEvent = Date.now();
      const entry = JSON.parse(e.data);
      setTrace((prev) => mergeTrace(prev, [entry]));
    });
    es.addEventListener('log', (e) => {
      lastEvent = Date.now();
      const { line } = JSON.parse(e.data);
      setLogs((prev) => (prev.length >= MAX_LINES ? [...prev.slice(-MAX_LINES + 1), line] : [...prev, line]));
    });
    es.onerror = () => {
      // EventSource reconnects by itself; the server replays the log, so start fresh. Polling keeps the status current.
      if (es.readyState === EventSource.CONNECTING) setLogs([]);
      if (es.readyState === EventSource.CLOSED) setConnectionError('Lost connection to the server.');
    };
    return () => {
      stopped = true;
      clearInterval(timer);
      es.close();
    };
  }, [jobId]);

  return { job, logs, trace, connectionError };
}

const MAX_TRACE = 1500;
function mergeTrace(prev, entries) {
  const next = prev.slice();
  for (const e of entries) {
    const i = next.findIndex((x) => x.id === e.id);
    if (i >= 0) next[i] = e;
    else next.push(e);
  }
  return next.length > MAX_TRACE ? next.slice(-MAX_TRACE) : next;
}

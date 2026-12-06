// Live job status + log lines over Server-Sent Events, with polling as a backup: some proxies and tunnels (such as
// the free Cloudflare demo link) hold the event stream back, and the page must still show the job and its result.
import { useEffect, useState } from 'react';

const MAX_LINES = 600;
const POLL_MS = 4000;

export function useJob(jobId) {
  const [job, setJob] = useState(null);
  const [logs, setLogs] = useState([]);
  const [connectionError, setConnectionError] = useState(null);

  useEffect(() => {
    setJob(null); // also when the job is cleared ("Start a new edit"), so the old result does not linger
    if (!jobId) return;
    setLogs([]);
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
    poll();
    const timer = setInterval(() => {
      if (Date.now() - lastEvent > POLL_MS) poll();
    }, POLL_MS);

    const es = new EventSource(`/api/jobs/${jobId}/events`);
    es.addEventListener('status', (e) => {
      lastEvent = Date.now();
      setJob(JSON.parse(e.data));
      setConnectionError(null);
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

  return { job, logs, connectionError };
}

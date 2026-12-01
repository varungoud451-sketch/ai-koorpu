// Live job status + log lines over Server-Sent Events.
import { useEffect, useState } from 'react';

const MAX_LINES = 600;

export function useJob(jobId) {
  const [job, setJob] = useState(null);
  const [logs, setLogs] = useState([]);
  const [connectionError, setConnectionError] = useState(null);

  useEffect(() => {
    if (!jobId) return;
    setLogs([]);
    setConnectionError(null);
    const es = new EventSource(`/api/jobs/${jobId}/events`);
    es.addEventListener('status', (e) => {
      setJob(JSON.parse(e.data));
      setConnectionError(null);
    });
    es.addEventListener('log', (e) => {
      const { line } = JSON.parse(e.data);
      setLogs((prev) => (prev.length >= MAX_LINES ? [...prev.slice(-MAX_LINES + 1), line] : [...prev, line]));
    });
    es.onerror = () => {
      // EventSource reconnects by itself; the server replays the log, so start fresh.
      if (es.readyState === EventSource.CONNECTING) setLogs([]);
      if (es.readyState === EventSource.CLOSED) setConnectionError('Lost connection to the server.');
    };
    return () => es.close();
  }, [jobId]);

  return { job, logs, connectionError };
}

// Upload state for the two upload steps. Files upload one at a time, in the order they were picked,
// so the server keeps footage in the same order the user sees.
import { useCallback, useRef, useState } from 'react';
import { createDraft, removeFile, uploadFile } from './api.js';
import { FOOTAGE_MAX, REFERENCE_MAX, formatBytes, isVideo } from './files.js';

let nextKey = 1;

export function useUploads() {
  const [items, setItems] = useState([]); // { key, field, file, name, size, progress, status, error }
  const [notice, setNotice] = useState(null); // validation message shown above the steps
  const draftRef = useRef(null);
  const queue = useRef(Promise.resolve());
  const aborts = useRef(new Map());
  const removed = useRef(new Set());

  const patch = (key, p) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...p } : it)));

  const ensureDraft = useCallback(async () => {
    if (!draftRef.current) draftRef.current = createDraft().then((d) => d.id);
    try {
      return await draftRef.current;
    } catch (err) {
      draftRef.current = null;
      throw err;
    }
  }, []);

  const runUpload = useCallback(
    (item) => {
      queue.current = queue.current.then(async () => {
        if (removed.current.has(item.key)) return; // removed while waiting in the queue
        patch(item.key, { status: 'uploading', progress: 0, error: null });
        try {
          const draftId = await ensureDraft();
          const up = uploadFile(draftId, item.field, item.file, (progress) => patch(item.key, { progress }));
          aborts.current.set(item.key, up.abort);
          await up.promise;
          patch(item.key, { status: 'done', progress: 100 });
        } catch (err) {
          if (!err.cancelled) patch(item.key, { status: 'error', error: err.message });
        } finally {
          aborts.current.delete(item.key);
        }
      });
    },
    [ensureDraft],
  );

  const addFiles = useCallback(
    (field, fileList) => {
      setNotice(null);
      const files = [...fileList];
      const rejected = files.filter((f) => !isVideo(f));
      let accepted = files.filter(isVideo);
      const problems = [];
      if (rejected.length) problems.push(`${rejected.map((f) => `"${f.name}"`).join(', ')} ${rejected.length > 1 ? 'are' : 'is'} not a video.`);

      if (field === 'reference') {
        accepted = accepted.slice(0, 1);
        if (accepted[0] && accepted[0].size > REFERENCE_MAX) {
          problems.push(`The reference must be 200 MB or smaller (this one is ${formatBytes(accepted[0].size)}).`);
          accepted = [];
        }
      } else {
        const used = items.filter((it) => it.field === 'footage' && it.status !== 'error').reduce((s, it) => s + it.size, 0);
        let total = used;
        accepted = accepted.filter((f) => {
          if (total + f.size > FOOTAGE_MAX) return false;
          total += f.size;
          return true;
        });
        if (accepted.length < files.filter(isVideo).length) problems.push('Raw footage can be up to 1 GB in total. Some files were left out.');
      }
      if (problems.length) setNotice(problems.join(' '));
      if (!accepted.length) return;

      const newItems = accepted.map((file) => ({
        key: nextKey++,
        field,
        file,
        name: file.name,
        size: file.size,
        progress: 0,
        status: 'queued',
        error: null,
      }));

      // A new reference replaces the old one (the server replaces it too).
      if (field === 'reference') {
        items.filter((it) => it.field === 'reference').forEach((it) => {
          removed.current.add(it.key);
          aborts.current.get(it.key)?.();
        });
      }
      setItems((list) => [...(field === 'reference' ? list.filter((it) => it.field !== 'reference') : list), ...newItems]);
      newItems.forEach(runUpload);
    },
    [items, runUpload],
  );

  const remove = useCallback(
    async (key) => {
      const item = items.find((it) => it.key === key);
      if (!item) return;
      removed.current.add(key);
      aborts.current.get(key)?.();
      // Server index = position among footage that finished uploading.
      const serverIndex = items.filter((it) => it.field === 'footage' && it.status === 'done').findIndex((it) => it.key === key);
      setItems((list) => list.filter((it) => it.key !== key));
      if (item.status === 'done' && draftRef.current) {
        const draftId = await draftRef.current;
        try {
          await removeFile(draftId, item.field, serverIndex);
        } catch (err) {
          setNotice(err.message);
        }
      }
    },
    [items],
  );

  const retry = useCallback((key) => {
    const item = items.find((it) => it.key === key);
    if (!item) return;
    patch(key, { status: 'queued', error: null, progress: 0 });
    runUpload(item);
  }, [items, runUpload]);

  const reset = useCallback(() => {
    aborts.current.forEach((abort) => abort());
    draftRef.current = null;
    queue.current = Promise.resolve();
    setItems([]);
    setNotice(null);
  }, []);

  const reference = items.filter((it) => it.field === 'reference');
  const footage = items.filter((it) => it.field === 'footage');
  const ready =
    reference.length === 1 && reference[0].status === 'done' &&
    footage.length > 0 && footage.every((it) => it.status === 'done');

  return { reference, footage, addFiles, remove, retry, reset, ready, notice, setNotice, getDraftId: () => draftRef.current };
}

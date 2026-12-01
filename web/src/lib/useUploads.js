// Upload state for the reference and raw-footage cards. Files upload one at a time, in order,
// so the server keeps footage in the same order the user sees.
import { useCallback, useRef, useState } from 'react';
import { clearFootage, createDraft, removeFile, uploadFile } from './api.js';
import { FOOTAGE_MAX, REFERENCE_MAX, formatBytes, isVideo } from './files.js';

let nextKey = 1;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function useUploads() {
  const [items, setItems] = useState([]); // { key, field, file, name, size, progress, status, error }
  const [folderName, setFolderName] = useState(null);
  const [notices, setNotices] = useState({ reference: null, footage: null }); // { tone: 'info'|'error', text }
  const draftRef = useRef(null);
  const queue = useRef(Promise.resolve());
  const aborts = useRef(new Map());
  const removed = useRef(new Set());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const patch = (key, p) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...p } : it)));
  const notify = (field, notice) => setNotices((n) => ({ ...n, [field]: notice }));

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

  const drop = (keys) => {
    keys.forEach((k) => {
      removed.current.add(k);
      aborts.current.get(k)?.();
    });
    setItems((list) => list.filter((it) => !keys.includes(it.key)));
  };

  /** Remove every footage clip (local + server). */
  const clearAllFootage = useCallback(async () => {
    const footage = itemsRef.current.filter((it) => it.field === 'footage');
    drop(footage.map((it) => it.key));
    setFolderName(null);
    notify('footage', null);
    if (footage.some((it) => it.status === 'done') && draftRef.current) {
      try {
        await clearFootage(await draftRef.current);
      } catch (err) {
        notify('footage', { tone: 'error', text: err.message });
      }
    }
  }, []);

  /**
   * Add files to a card. options.folderName labels a picked folder; options.replace swaps out the current clips.
   */
  const addFiles = useCallback(
    async (field, fileList, { folderName: folder = null, replace = false } = {}) => {
      const all = [...fileList];
      const videos = all.filter(isVideo);
      const ignored = all.length - videos.length;

      if (field === 'reference') {
        const file = videos[0];
        if (!file) return notify('reference', { tone: 'error', text: 'That isn’t a supported video. Use MP4, MOV, MKV, WebM or M4V.' });
        if (file.size > REFERENCE_MAX) {
          return notify('reference', { tone: 'error', text: `The reference must be 200 MB or smaller. This one is ${formatBytes(file.size)}.` });
        }
        notify('reference', null);
        drop(itemsRef.current.filter((it) => it.field === 'reference').map((it) => it.key));
        const item = { key: nextKey++, field, file, name: file.name, size: file.size, progress: 0, status: 'queued', error: null };
        setItems((list) => [...list, item]);
        runUpload(item);
        return;
      }

      if (!videos.length) {
        return notify('footage', {
          tone: 'error',
          text: all.length ? `No video files found${folder ? ` in “${folder}”` : ''}. Supported: MP4, MOV, MKV, WebM, M4V.` : 'That folder is empty.',
        });
      }
      if (replace) await clearAllFootage();

      const current = replace ? [] : itemsRef.current.filter((it) => it.field === 'footage' && it.status !== 'error');
      let total = current.reduce((s, it) => s + it.size, 0);
      const accepted = [];
      let overLimit = 0;
      for (const f of videos) {
        if (total + f.size > FOOTAGE_MAX) overLimit++;
        else {
          accepted.push(f);
          total += f.size;
        }
      }

      const parts = [];
      if (ignored) parts.push(`ignored ${plural(ignored, 'non-video file')}`);
      if (overLimit) parts.push(`left out ${plural(overLimit, 'clip')} to stay under 1 GB`);
      notify('footage', parts.length ? { tone: overLimit ? 'error' : 'info', text: `Added ${plural(accepted.length, 'clip')}; ${parts.join(' and ')}.` } : null);
      if (!accepted.length) return;

      if (folder) setFolderName(folder);
      const newItems = accepted.map((file) => ({
        key: nextKey++, field, file, name: file.name, size: file.size, progress: 0, status: 'queued', error: null,
      }));
      setItems((list) => [...list, ...newItems]);
      newItems.forEach(runUpload);
    },
    [runUpload, clearAllFootage],
  );

  const remove = useCallback(async (key) => {
    const list = itemsRef.current;
    const item = list.find((it) => it.key === key);
    if (!item) return;
    // Server index = position among footage that finished uploading.
    const serverIndex = list.filter((it) => it.field === 'footage' && it.status === 'done').findIndex((it) => it.key === key);
    drop([key]);
    if (item.field === 'footage' && list.filter((it) => it.field === 'footage').length === 1) setFolderName(null);
    if (item.status === 'done' && draftRef.current) {
      try {
        await removeFile(await draftRef.current, item.field, serverIndex);
      } catch (err) {
        notify(item.field, { tone: 'error', text: err.message });
      }
    }
  }, []);

  const retry = useCallback((key) => {
    const item = itemsRef.current.find((it) => it.key === key);
    if (!item) return;
    patch(key, { status: 'queued', error: null, progress: 0 });
    runUpload(item);
  }, [runUpload]);

  /** Stop uploads that haven't finished for one card. */
  const cancelPending = useCallback((field) => {
    drop(itemsRef.current.filter((it) => it.field === field && (it.status === 'uploading' || it.status === 'queued')).map((it) => it.key));
  }, []);

  const reset = useCallback(() => {
    aborts.current.forEach((abort) => abort());
    draftRef.current = null;
    queue.current = Promise.resolve();
    setItems([]);
    setFolderName(null);
    setNotices({ reference: null, footage: null });
  }, []);

  const reference = items.find((it) => it.field === 'reference') || null;
  const footage = items.filter((it) => it.field === 'footage');
  const footageBytes = footage.reduce((s, it) => s + it.size, 0);
  const footageUploaded = footage.reduce((s, it) => s + (it.size * it.progress) / 100, 0);
  const referenceReady = reference?.status === 'done';
  const footageReady = footage.length > 0 && footage.every((it) => it.status === 'done');

  return {
    reference,
    footage,
    folderName,
    footageBytes,
    footageProgress: footageBytes ? Math.round((footageUploaded / footageBytes) * 100) : 0,
    referenceReady,
    footageReady,
    ready: referenceReady && footageReady,
    notices,
    dismissNotice: (field) => notify(field, null),
    addFiles,
    remove,
    retry,
    cancelPending,
    clearAllFootage,
    reset,
    getDraftId: () => draftRef.current,
  };
}

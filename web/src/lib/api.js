// Small client for the AI Koorpu API.

async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  // Long requests (chat revisions) always answer 200 and report problems as { error }.
  if (!res.ok || data.error) {
    const err = new Error(data.error || `Request failed (${res.status}).`);
    err.status = res.status;
    err.code = data.code;
    err.data = data;
    if (res.status === 401) window.dispatchEvent(new Event('koorpu:signed-out'));
    throw err;
  }
  return data;
}

export const getMe = () => request('GET', '/api/me');
export const getWhatsApp = () => request('GET', '/api/settings/whatsapp');
export const saveWhatsApp = (phone, consent) => request('PUT', '/api/settings/whatsapp', { phone, consent });
export const removeWhatsApp = () => request('DELETE', '/api/settings/whatsapp');
export const skipWhatsApp = () => request('POST', '/api/settings/whatsapp/skip');
export const testWhatsApp = (kind) => request('POST', '/api/settings/whatsapp/test', { kind });
export const signOut = () => request('POST', '/auth/logout');
/** High-risk action: the server needs the typed word DELETE. */
export const deleteAccount = (confirm) => request('DELETE', '/api/account', { confirm });
export const guestSignIn = (next) => request('POST', '/auth/guest', { next });
export const listJobs = () => request('GET', '/api/jobs');
export const createDraft = () => request('POST', '/api/drafts');
export const startJob = (id, options = {}) => request('POST', `/api/drafts/${id}/start`, options);
export const answerAssets = (id, approve, selections = {}) => request('POST', `/api/jobs/${id}/assets`, { approve, selections });
export const answerPlanReview = (id, decision, comment = '') => request('POST', `/api/jobs/${id}/plan-review`, { decision, comment });
export const answerTranscript = (id, decision, edits = {}) => request('POST', `/api/jobs/${id}/transcript`, { decision, edits });
export const thumbUrl = (id, name) => `/api/jobs/${id}/thumbs/${name}`;
export const creditsUrl = (id) => `/api/jobs/${id}/credits`;
export const getConfig = () => request('GET', '/api/config');
export const getStyleMemory = () => request('GET', '/api/settings/style');
export const clearStyleMemory = () => request('DELETE', '/api/settings/style');
export const getJob = (id) => request('GET', `/api/jobs/${id}`);
export const removeFile = (id, field, index) =>
  request('DELETE', `/api/drafts/${id}/files/${field}${field === 'footage' ? `/${index}` : ''}`);
export const clearFootage = (id) => request('DELETE', `/api/drafts/${id}/files/footage`);
export const cancelJob = (id) => request('POST', `/api/jobs/${id}/cancel`);
export const retryJob = (id) => request('POST', `/api/jobs/${id}/retry`);
export const sendChat = (id, message) => request('POST', `/api/jobs/${id}/chat`, { message });

export const referenceUrl = (id) => `/api/jobs/${id}/reference`;
export const resultUrl = (id, v) => `/api/jobs/${id}/result?inline=1&v=${v}`;
export const downloadUrl = (id, v) => `/api/jobs/${id}/result?v=${v}`;

/** Uploads one file with real progress. Returns { promise, abort }. */
export function uploadFile(draftId, field, file, onProgress) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    const form = new FormData();
    form.append(field, file, file.name);
    xhr.open('POST', `/api/drafts/${draftId}/files`);
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response);
      else reject(new Error(xhr.response?.error || `Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error('Network error. Check your connection and try again.'));
    xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled.'), { cancelled: true }));
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}

// Notifications (Settings → Notifications) and the public watch page.
export const getNotifySettings = () => request('GET', '/api/settings/notifications');
export const saveNotifySettings = (prefs) => request('PUT', '/api/settings/notifications', prefs);
export const getWatch = (token) => request('GET', `/api/watch/${encodeURIComponent(token)}`);
export const watchVideoUrl = (token, v, download = false) => `/api/watch/${encodeURIComponent(token)}/video?v=${v}${download ? '&download=1' : ''}`;

// Public pages: Showcase videos and the Pricing waitlist.
export const getShowcase = () => request('GET', '/api/showcase');
export const joinWaitlist = (email, plan) => request('POST', '/api/waitlist', { email, plan });

// Plans and payments (Razorpay).
export const getPlans = () => request('GET', '/api/plans');
export const getBilling = () => request('GET', '/api/billing');
export const createOrder = (product) => request('POST', '/api/payments/order', { product });
export const verifyPayment = (resp) => request('POST', '/api/payments/verify', resp);
export const syncPayments = () => request('POST', '/api/payments/sync');
// Direct UPI payments (QR + UPI transaction ID, approved by the owner).
export const createUpiOrder = (product) => request('POST', '/api/payments/upi/order', { product });
export const claimUpiPayment = (orderId, utr) => request('POST', '/api/payments/upi/claim', { orderId, utr });
export const getPaymentReview = (token) => request('GET', `/api/payment-review/${encodeURIComponent(token)}`);
export const decidePaymentReview = (token, body) => request('POST', `/api/payment-review/${encodeURIComponent(token)}`, body);
export const listAdminPayments = () => request('GET', '/api/admin/payments');
export const decideAdminPayment = (id, body) => request('POST', `/api/admin/payments/${encodeURIComponent(id)}`, body);

// Exports (dialog on the result screen) and the demo "View as plan" switch.
export const getExportInfo = (id) => request('GET', `/api/jobs/${id}/export`);
export const startExport = (id, settings) => request('POST', `/api/jobs/${id}/export`, settings);
export const getExportStatus = (id, exportId) => request('GET', `/api/jobs/${id}/exports/${exportId}`);
export const setDemoPlan = (plan) => request('POST', '/api/demo/view-as', { plan });

// My Music (private library) and generated music.
export const getMusic = () => request('GET', '/api/music');
export const renameTrack = (id, name) => request('PATCH', `/api/music/${id}`, { name });
export const deleteTrack = (id) => request('DELETE', `/api/music/${id}`);
export const trackAudioUrl = (id) => `/api/music/${id}/audio`;
export const generatedAudioUrl = (mood) => `/api/music/generated/${mood}`;

// Style Skills (Creator).
export const getSkills = () => request('GET', '/api/skills');
export const renameSkill = (id, name) => request('PATCH', `/api/skills/${id}`, { name });
export const deleteSkill = (id) => request('DELETE', `/api/skills/${id}`);

/** Trains a new skill (no id) or improves one: { name, brand, notes, jobs[], videos[] }. Returns { promise, abort }. */
export function sendSkill(id, { name, brand, notes, jobs = [], videos = [] }, onProgress) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    const form = new FormData();
    if (name != null) form.append('name', name);
    if (brand != null) form.append('brand', JSON.stringify(brand));
    if (notes != null) form.append('notes', notes);
    if (jobs.length) form.append('jobs', jobs.join(','));
    for (const v of videos) form.append('example', v, v.name);
    xhr.open('POST', id ? `/api/skills/${id}/improve` : '/api/skills');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(xhr.response);
      const data = xhr.response || {};
      reject(Object.assign(new Error(data.error || `Upload failed (${xhr.status}).`), { status: xhr.status, code: data.code, data }));
    };
    xhr.onerror = () => reject(new Error('Network error. Check your connection and try again.'));
    xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled.'), { cancelled: true }));
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}

/** Uploads one track with progress. Errors carry status/code/data (402 names the plan). Returns { promise, abort }. */
export function uploadTrack(file, { name, rights }, onProgress) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('rights', rights ? 'true' : 'false');
    if (name) form.append('name', name);
    form.append('track', file, file.name);
    xhr.open('POST', '/api/music');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(xhr.response);
      const data = xhr.response || {};
      reject(Object.assign(new Error(data.error || `Upload failed (${xhr.status}).`), { status: xhr.status, code: data.code, data }));
    };
    xhr.onerror = () => reject(new Error('Network error. Check your connection and try again.'));
    xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled.'), { cancelled: true }));
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}

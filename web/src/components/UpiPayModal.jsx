// Pay window for direct UPI payments: a QR code for the exact amount, an "Open UPI app" button on phones, then the
// buyer types the 12-digit UPI transaction ID (UTR). The owner checks it and approves; this window waits for that.
import { useEffect, useId, useRef, useState } from 'react';
import { Check, Clock, Copy, Loader2, ShieldCheck, Smartphone, X } from 'lucide-react';
import { claimUpiPayment, createUpiOrder, getBilling } from '../lib/api.js';

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const STEPS = ['Scan the QR code with any UPI app', 'Pay the exact amount', 'Enter the UPI transaction ID below'];

export default function UpiPayModal({ productId, onClose, onPaid }) {
  const titleId = useId();
  const utrId = useId();
  const closeRef = useRef(null);
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [claim, setClaim] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    createUpiOrder(productId).then((o) => live && setOrder(o)).catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [productId]);

  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);

  // After submitting: check every 15 seconds whether the owner approved it.
  useEffect(() => {
    if (claim?.status !== 'pending') return undefined;
    const t = setInterval(async () => {
      const billing = await getBilling().catch(() => null);
      const now = billing?.upiClaims?.find((c) => c.id === claim.id);
      if (!now || now.status === 'pending') return;
      setClaim(now);
      if (now.status === 'approved') onPaid?.(billing);
    }, 15000);
    return () => clearInterval(t);
  }, [claim, onPaid]);

  const submit = async (e) => {
    e.preventDefault();
    const clean = utr.replace(/[\s-]/g, '');
    if (!/^\d{12}$/.test(clean)) return setError('Enter the 12-digit UPI transaction ID (UTR) from your payment app.');
    setBusy(true);
    setError('');
    try {
      const r = await claimUpiPayment(order.orderId, clean);
      setClaim(r.claim);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(order.upiId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: the ID is visible anyway
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-ink/55 p-3 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="relative grid max-h-[94vh] w-full max-w-[820px] animate-fade-up overflow-y-auto rounded-[22px] bg-white shadow-[0_24px_60px_-20px_rgba(11,18,32,.5)] md:grid-cols-[300px_1fr] md:overflow-hidden">
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close"
          className="absolute top-3 right-3 z-10 flex size-9 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white md:text-muted md:hover:bg-canvas md:hover:text-ink">
          <X size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>

        {/* Summary panel */}
        <div className="relative overflow-hidden bg-ink p-6 text-white md:p-8">
          <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-24 size-64 rounded-full bg-orange opacity-30 blur-[80px]" />
          <p className="relative flex items-center gap-2 font-display text-[17px] font-bold tracking-[-0.02em]">
            <span className="flex size-8 items-center justify-center rounded-[10px] bg-orange text-[13px]">AK</span> AI Koorpu
          </p>
          <div className="relative mt-6 md:mt-10">
            <p className="text-[13px] text-white/60">You're paying for</p>
            <h2 id={titleId} className="mt-1 font-display text-[22px] font-semibold tracking-[-0.02em]">{order?.label || 'Your plan'}</h2>
            <p className="mt-3 font-display text-[40px] leading-none font-bold tracking-[-0.04em]">{order ? rupees(order.amount) : '…'}</p>
            <p className="mt-2 text-[12px] text-white/55">One-time payment · no auto-renew</p>
          </div>
          <ol className="relative mt-6 hidden space-y-3 md:mt-10 md:block">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-start gap-3 text-[14px] text-white/85">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white/12 text-[12px] font-semibold">{i + 1}</span>{s}
              </li>
            ))}
          </ol>
          <p className="relative mt-6 hidden items-center gap-2 text-[12px] text-white/55 md:mt-10 md:flex">
            <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" /> Paid straight to AI Koorpu by UPI
          </p>
        </div>

        {/* Pay panel */}
        <div className="p-6 md:max-h-[94vh] md:overflow-y-auto md:p-8">
          {!order && !error && (
            <div className="flex min-h-[320px] items-center justify-center text-muted" role="status">
              <Loader2 size={22} className="animate-spin" aria-hidden="true" /><span className="ml-2 text-[14px]">Making your QR code…</span>
            </div>
          )}

          {!order && error && (
            <div className="flex min-h-[260px] flex-col items-center justify-center text-center">
              <p role="alert" className="max-w-[340px] text-[15px] text-ink">{error}</p>
              <button type="button" onClick={onClose} className="btn-secondary mt-6 h-11 rounded-[12px] px-6 text-[14px] font-medium">Close</button>
            </div>
          )}

          {order && !claim && (
            <>
              <h3 className="text-[15px] font-semibold text-ink">Scan and pay with any UPI app</h3>
              <p className="mt-1 text-[13px] text-muted">Google Pay, PhonePe, Paytm, BHIM or your bank's app.</p>
              <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row sm:items-start">
                <div className="rounded-[18px] border border-line bg-white p-3 shadow-[var(--shadow-card)]">
                  <img src={order.qr} alt={`UPI QR code to pay ${rupees(order.amount)} to ${order.payee}`} width="196" height="196" className="block size-[196px]" />
                  <p className="mt-2 text-center text-[13px] font-semibold text-ink">{rupees(order.amount)}</p>
                </div>
                <div className="w-full min-w-0 flex-1 space-y-3 text-[13px]">
                  <a href={order.uri} className="btn-primary inline-flex h-11 w-full items-center justify-center gap-2 rounded-[12px] text-[14px] font-medium sm:hidden">
                    <Smartphone size={16} strokeWidth={1.75} aria-hidden="true" /> Open UPI app
                  </a>
                  <div className="rounded-[12px] bg-canvas px-3.5 py-3">
                    <p className="text-muted">Pay to UPI ID</p>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p className="min-w-0 font-semibold break-all text-ink">{order.upiId}</p>
                      <button type="button" onClick={copyId} className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[12px] font-medium text-blue hover:bg-white">
                        {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                  <div className="rounded-[12px] bg-canvas px-3.5 py-3">
                    <p className="text-muted">Payment note</p>
                    <p className="mt-0.5 font-semibold text-ink">{order.ref}</p>
                  </div>
                  <p className="text-faint">Pay exactly {rupees(order.amount)}. A different amount can't be matched.</p>
                </div>
              </div>

              <form onSubmit={submit} className="mt-6 border-t border-line pt-5" noValidate>
                <label htmlFor={utrId} className="text-[14px] font-semibold text-ink">After paying, enter the UPI transaction ID</label>
                <p className="mt-1 text-[12px] text-muted">The 12-digit number in your payment app, called UPI transaction ID, UTR or UPI Ref No.</p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input id={utrId} inputMode="numeric" autoComplete="off" maxLength={16} placeholder="e.g. 412345678901" value={utr}
                    onChange={(e) => setUtr(e.target.value.replace(/[^\d\s-]/g, ''))} aria-invalid={Boolean(error)} aria-describedby={error ? `${utrId}-err` : undefined}
                    className="h-12 min-w-0 flex-1 rounded-[12px] border border-line px-4 text-[16px] tracking-[0.04em] text-ink outline-none focus:border-orange focus:ring-2 focus:ring-orange/25" />
                  <button type="submit" disabled={busy} className="btn-primary inline-flex h-12 items-center justify-center gap-2 rounded-[12px] px-6 text-[15px] font-medium">
                    {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}{busy ? 'Sending…' : 'I have paid'}
                  </button>
                </div>
                {error && <p id={`${utrId}-err`} role="alert" className="mt-2 text-[13px] text-[#c2410c]">{error}</p>}
              </form>
            </>
          )}

          {claim?.status === 'pending' && (
            <div className="flex min-h-[320px] flex-col items-center justify-center text-center" role="status">
              <span className="flex size-14 items-center justify-center rounded-full bg-orange-tint text-orange-ink"><Clock size={26} strokeWidth={1.75} aria-hidden="true" /></span>
              <h3 className="mt-4 font-display text-[21px] font-bold tracking-[-0.02em] text-ink">Payment sent for checking</h3>
              <p className="mt-2 max-w-[380px] text-[14px] leading-relaxed text-muted">
                We're matching your UPI transaction ending <b className="text-ink">{claim.utrEnd}</b> with our account. Your edits unlock as soon as it's confirmed,
                usually within a few hours. We'll email you, and you can see it in Settings.
              </p>
              <button type="button" onClick={onClose} className="btn-secondary mt-6 h-11 rounded-[12px] px-6 text-[14px] font-medium">Close</button>
            </div>
          )}

          {claim?.status === 'approved' && (
            <div className="flex min-h-[320px] flex-col items-center justify-center text-center" role="status">
              <span className="flex size-14 items-center justify-center rounded-full bg-[#e7f6ee] text-success"><Check size={26} strokeWidth={2} aria-hidden="true" /></span>
              <h3 className="mt-4 font-display text-[21px] font-bold tracking-[-0.02em] text-ink">Payment confirmed 🎉</h3>
              <p className="mt-2 text-[14px] text-muted">{claim.label} is active.</p>
            </div>
          )}

          {claim?.status === 'rejected' && (
            <div className="flex min-h-[320px] flex-col items-center justify-center text-center">
              <h3 className="font-display text-[21px] font-bold tracking-[-0.02em] text-ink">We couldn't confirm this payment</h3>
              <p role="alert" className="mt-2 max-w-[380px] text-[14px] text-muted">{claim.reason} If money left your account, email aikoorpuofficial@gmail.com with a screenshot.</p>
              <button type="button" onClick={onClose} className="btn-secondary mt-6 h-11 rounded-[12px] px-6 text-[14px] font-medium">Close</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Owner pages for direct UPI payments: the private review link from the payment email (/payment-review/<token>) and
// the list of all payments (/admin/payments, Google account in ADMIN_EMAILS). Check the UPI app first, then decide.
import { useEffect, useState } from 'react';
import { Check, Clock, Loader2, X } from 'lucide-react';
import { decideAdminPayment, decidePaymentReview, getPaymentReview, listAdminPayments } from '../lib/api.js';
import { Link } from '../lib/router.jsx';

const when = (t) => (t ? new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const REJECT_REASONS = [
  ['not_received', 'Money not received'],
  ['wrong_amount', 'Wrong amount'],
];

function StatusTag({ status }) {
  const map = {
    pending: ['bg-orange-tint text-orange-ink', 'Waiting', Clock],
    approved: ['bg-[#e7f6ee] text-success', 'Approved', Check],
    rejected: ['bg-[#f1ede8] text-muted', 'Rejected', X],
  };
  const [cls, label, Icon] = map[status] || map.pending;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold ${cls}`}><Icon size={12} strokeWidth={2.25} aria-hidden="true" />{label}</span>;
}

function Row({ label, children, strong }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className={`min-w-0 text-right text-[14px] break-all ${strong ? 'font-display text-[18px] font-bold tracking-[0.02em] text-ink' : 'font-medium text-ink'}`}>{children}</dd>
    </div>
  );
}

/** One payment with Approve / Reject. `onDecide(body)` returns the updated payment. */
function PaymentCard({ payment, onDecide, compact = false }) {
  const [p, setP] = useState(payment);
  const [busy, setBusy] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setP(payment), [payment]);

  const act = async (body) => {
    setBusy(body.action);
    setError('');
    try {
      setP(await onDecide(body));
      setRejecting(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <article className={`rounded-[20px] border border-line bg-white shadow-[var(--shadow-card)] ${compact ? 'p-5' : 'p-6 sm:p-8'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[19px] font-semibold tracking-[-0.02em] text-ink">{p.label} · ₹{p.amount}</h2>
        <StatusTag status={p.status} />
      </div>
      <dl className="mt-3 divide-y divide-line">
        <Row label="UPI transaction ID (UTR)" strong>{p.utr}</Row>
        <Row label="Amount to look for">₹{p.amount} to {p.upiId}</Row>
        <Row label="Payment note">{p.ref}</Row>
        <Row label="Buyer">{p.buyer?.name ? `${p.buyer.name} · ` : ''}{p.buyer?.email || 'unknown'}</Row>
        <Row label="Submitted">{when(p.claimedAt)}</Row>
        {p.decidedAt && <Row label={p.status === 'approved' ? 'Approved' : 'Rejected'}>{when(p.decidedAt)}{p.reason ? ` · ${p.reason}` : ''}</Row>}
      </dl>
      {p.alreadyBought && <p className="mt-3 rounded-[12px] bg-orange-tint px-4 py-2.5 text-[13px] text-orange-ink">This account already has {p.label}. Approving adds it again.</p>}

      {p.status === 'pending' && !rejecting && (
        <>
          <p className="mt-4 text-[13px] text-muted">Open your UPI app or bank and find ₹{p.amount} with this UTR. Approve only if the money arrived.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <button type="button" disabled={Boolean(busy)} onClick={() => act({ action: 'approve' })}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-[12px] bg-success text-[15px] font-medium text-white hover:brightness-95 disabled:opacity-60">
              {busy === 'approve' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Check size={16} strokeWidth={2} aria-hidden="true" />} Money received, approve
            </button>
            <button type="button" disabled={Boolean(busy)} onClick={() => setRejecting(true)} className="btn-secondary inline-flex h-12 items-center justify-center rounded-[12px] text-[15px] font-medium">
              Reject
            </button>
          </div>
        </>
      )}
      {p.status === 'pending' && rejecting && (
        <div className="mt-4 rounded-[14px] border border-line p-4">
          <p className="text-[14px] font-semibold text-ink">Why are you rejecting it?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {REJECT_REASONS.map(([key, label]) => (
              <button key={key} type="button" disabled={Boolean(busy)} onClick={() => act({ action: 'reject', reason: key })}
                className="h-10 rounded-full border border-line px-4 text-[14px] text-ink hover:border-ink disabled:opacity-60">{label}</button>
            ))}
            <button type="button" onClick={() => setRejecting(false)} className="h-10 rounded-full px-4 text-[14px] text-muted hover:text-ink">Cancel</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-[13px] text-[#c2410c]">{error}</p>}
      {!compact && p.status !== 'pending' && (
        <p className="mt-4 text-[13px] text-muted">{p.status === 'approved' ? 'Done. The buyer’s edits are unlocked and they got an email.' : 'Done. The buyer got an email with the reason.'}</p>
      )}
    </article>
  );
}

function Shell({ title, text, children }) {
  return (
    <main className="min-h-[calc(100vh-4rem)] bg-canvas py-12 sm:py-16">
      <div className="mx-auto max-w-[640px] px-5 sm:px-8">
        <p className="text-[13px] font-semibold tracking-[0.08em] text-blue uppercase">Owner</p>
        <h1 className="mt-2 font-display text-[30px] font-bold tracking-[-0.03em] text-ink sm:text-[36px]">{title}</h1>
        {text && <p className="mt-2 text-[15px] text-muted">{text}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </main>
  );
}

const Loading = () => <div className="flex justify-center py-16 text-muted" role="status"><Loader2 size={22} className="animate-spin" aria-label="Loading" /></div>;

/** /payment-review/<token>: opened from the payment email. */
export function PaymentReviewPage({ token }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    getPaymentReview(token).then((d) => setState({ payment: d.payment })).catch((err) => setState({ error: err.message }));
  }, [token]);
  return (
    <Shell title="Check a UPI payment" text="Someone says they paid. Match it with your UPI app, then decide.">
      {state.loading && <Loading />}
      {state.error && <p role="alert" className="rounded-[16px] border border-line bg-white p-6 text-[15px] text-ink">{state.error}</p>}
      {state.payment && <PaymentCard payment={state.payment} onDecide={(body) => decidePaymentReview(token, body).then((d) => d.payment)} />}
    </Shell>
  );
}

/** /admin/payments: every submitted UPI payment, waiting ones first. */
export function AdminPaymentsPage() {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    listAdminPayments().then((d) => setState({ payments: d.payments })).catch((err) => setState({ error: err.status === 404 || err.status === 401 ? 'denied' : err.message }));
  }, []);
  const waiting = state.payments?.filter((p) => p.status === 'pending').length || 0;
  return (
    <Shell title="UPI payments" text={state.payments ? (waiting ? `${waiting} waiting for you.` : 'Nothing waiting. 🎉') : ''}>
      {state.loading && <Loading />}
      {state.error === 'denied' && (
        <p className="rounded-[16px] border border-line bg-white p-6 text-[15px] text-ink">
          This page is only for the owner. Sign in with the owner’s Google account, or use the link in the payment email. <Link to="/" className="font-medium text-blue hover:underline">Go home</Link>
        </p>
      )}
      {state.error && state.error !== 'denied' && <p role="alert" className="text-[15px] text-ink">{state.error}</p>}
      {state.payments?.length === 0 && <p className="rounded-[16px] border border-line bg-white p-6 text-[15px] text-muted">No UPI payments yet.</p>}
      <div className="space-y-4">
        {state.payments?.map((p) => <PaymentCard key={p.id} payment={p} compact onDecide={(body) => decideAdminPayment(p.id, body).then((d) => d.payment)} />)}
      </div>
    </Shell>
  );
}

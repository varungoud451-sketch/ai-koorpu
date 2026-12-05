// Razorpay Standard Checkout: the server creates the order and checks the payment; this only opens the payment window
// (UPI QR code, UPI apps, cards, netbanking, wallets) and reports back.
import { createOrder, syncPayments, verifyPayment } from './api.js';

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';
let loading = null;

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error('Could not open the payment window. Check your internet connection and try again.'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Opens the checkout for a product. Resolves { status: 'paid', billing } | { status: 'closed', billing? };
 * rejects with an Error (err.code from the server, e.g. 'google_required', 'already_bought', 'payments_off').
 */
export async function buyProduct(productId) {
  const order = await createOrder(productId);
  await loadCheckout();
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    const rzp = new window.Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: order.name,
      description: order.description,
      prefill: order.prefill,
      notes: { product: productId },
      theme: { color: '#ff6a2b' },
      handler: async (resp) => {
        try {
          const billing = await verifyPayment(resp);
          finish(resolve, { status: 'paid', billing });
        } catch (err) {
          // The signature check failed or the network dropped: ask the server to check with Razorpay directly.
          const billing = await syncPayments().catch(() => null);
          if (billing?.added?.length) finish(resolve, { status: 'paid', billing });
          else finish(reject, err);
        }
      },
      modal: {
        confirm_close: true,
        ondismiss: async () => {
          // Closed the window: maybe after paying by QR. Check before saying nothing happened.
          const billing = await syncPayments().catch(() => null);
          finish(resolve, billing?.added?.length ? { status: 'paid', billing } : { status: 'closed', billing });
        },
      },
    });
    rzp.on('payment.failed', () => {
      // Razorpay shows the failure and lets the user retry inside the same window; nothing to do here.
    });
    rzp.open();
  });
}

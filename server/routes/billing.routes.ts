import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { sensitiveLimiter } from "../middleware/security";
import { stripe } from "../services/stripe.service";
import { adminDb } from "../config/firebase";
import { FieldValue } from "firebase-admin/firestore";

const router = Router();

router.post("/create-checkout-session", sensitiveLimiter, authenticate, async (req, res) => {
  const { plan } = req.body;
  if (!stripe) {
    return res.status(402).json({ error: "Payment provider is not configured yet." });
  }

  const validPlans = {
    premium: process.env.STRIPE_PREMIUM_PRICE_ID,
    elite: process.env.STRIPE_ELITE_PRICE_ID
  };

  const priceId = validPlans[plan as keyof typeof validPlans];
  if (!priceId) {
    return res.status(400).json({ error: "Invalid plan selected or missing price ID." });
  }

  try {
    const origin = process.env.APP_ORIGIN || process.env.CLIENT_URL || "http://localhost:5173";
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'subscription',
      line_items: [{
        price: priceId,
        quantity: 1,
      }],
      success_url: `${origin}?success=true`,
      cancel_url: `${origin}?canceled=true`,
      metadata: {
        userId: (req as any).user.uid,
        plan: plan
      }
    });

    res.json({ url: session.url });
  } catch (err: any) {
    console.error("Stripe session creation failed", err);
    res.status(500).json({ error: "Failed to create checkout session." });
  }
});

router.post("/webhook", async (req, res) => {
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
    return res.status(400).send("Stripe not configured");
  }

  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent((req as any).rawBody, sig as string, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err: any) {
    console.error("Webhook signature verification failed.", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as any;
      const userId = session.metadata?.userId;
      const plan = session.metadata?.plan;

      if (userId && plan && adminDb) {
        await adminDb.collection('users').doc(userId).set({
          subscription: {
            plan: plan,
            status: 'active',
            stripeCustomerId: session.customer,
            stripeSubscriptionId: session.subscription,
            updatedAt: FieldValue.serverTimestamp()
          }
        }, { merge: true });
        console.log(`Upgraded user ${userId} to ${plan}`);
      }
    } else if (event.type === 'customer.subscription.deleted') {
      const subscription = event.data.object as any;
      const customerId = subscription.customer as string;
      if (adminDb) {
        const usersRef = adminDb.collection('users');
        const snapshot = await usersRef.where('subscription.stripeCustomerId', '==', customerId).get();
        if (!snapshot.empty) {
          const doc = snapshot.docs[0];
          await doc.ref.set({
            subscription: {
              plan: 'free',
              status: 'canceled',
              updatedAt: FieldValue.serverTimestamp()
            }
          }, { merge: true });
          console.log(`Downgraded user ${doc.id} due to subscription deletion`);
        }
      }
    }

    res.json({ received: true });
  } catch (err) {
    console.error("Webhook processing failed", err);
    res.status(500).send("Processing failed");
  }
});

export default router;

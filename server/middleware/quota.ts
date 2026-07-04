import { Request, Response, NextFunction } from "express";
import { adminDb } from "../config/firebase";
import { FieldValue } from "firebase-admin/firestore";

export async function checkQuota(req: Request, res: Response, next: NextFunction) {
  if (!adminDb) {
    if (process.env.FINX_ALLOW_LOCAL_AUTH_BYPASS === 'true' && process.env.NODE_ENV !== 'production') {
      return next();
    }
    return res.status(503).json({ error: "Firebase Admin is not configured. Service Unavailable." });
  }
  const user = (req as any).user;
  try {
    const userRef = adminDb.collection("users").doc(user.uid);
    const usageRef = userRef.collection("usage").doc("ai");

    // Optimistic reservation
    await usageRef.set({ count: FieldValue.increment(1) }, { merge: true });
    const usageDoc = await usageRef.get();
    const currentUsage = usageDoc.data()?.count || 1;

    const userDoc = await userRef.get();
    const sub = userDoc.data()?.subscription?.plan || "free";

    // Simplistic quota mapping
    const aiLimit = sub === "free" ? 10 : (sub === "premium" ? 100 : 9999);

    if (currentUsage > aiLimit) {
      await usageRef.set({ count: FieldValue.increment(-1) }, { merge: true });
      return res.status(403).json({ error: "Subscription plan AI usage limit reached." });
    }

    // Refund on failure
    res.on('finish', () => {
      if (res.statusCode >= 400 && res.statusCode !== 429) { // Don't refund rate limits if they hit logic, but wait, 400+ means failure, refund it.
        usageRef.set({ count: FieldValue.increment(-1) }, { merge: true }).catch(console.error);
      }
    });

    next();
  } catch (error: any) {
    if (error.code === 7 && process.env.NODE_ENV !== 'production') {
      console.warn("Dev mode: Bypassing quota check due to missing Firestore permissions (PERMISSION_DENIED). Configure FIREBASE_SERVICE_ACCOUNT_KEY in .env to enable quota.");
      return next();
    }
    console.error("Quota check failed", error);
    return res.status(500).json({ error: "Internal server error" });
  }
}

export async function checkStatementQuota(req: Request, res: Response, next: NextFunction) {
  if (!adminDb) {
    if (process.env.FINX_ALLOW_LOCAL_AUTH_BYPASS === 'true' && process.env.NODE_ENV !== 'production') {
      return next();
    }
    return res.status(503).json({ error: "Firebase Admin is not configured. Service Unavailable." });
  }
  const user = (req as any).user;
  try {
    const userRef = adminDb.collection("users").doc(user.uid);
    const usageRef = userRef.collection("usage").doc("statements");

    // Optimistic reservation
    await usageRef.set({ count: FieldValue.increment(1) }, { merge: true });
    const usageDoc = await usageRef.get();
    const currentUsage = usageDoc.data()?.count || 1;

    const userDoc = await userRef.get();
    const sub = userDoc.data()?.subscription?.plan || "free";

    const statementLimit = sub === "free" ? 2 : (sub === "premium" ? 10 : 9999);

    if (currentUsage > statementLimit) {
      await usageRef.set({ count: FieldValue.increment(-1) }, { merge: true });
      return res.status(403).json({ error: "Subscription plan statement limit reached." });
    }

    // Refund on failure
    res.on('finish', () => {
      if (res.statusCode >= 400 && res.statusCode !== 429) {
        usageRef.set({ count: FieldValue.increment(-1) }, { merge: true }).catch(console.error);
      }
    });

    next();
  } catch (error: any) {
    if (error.code === 7 && process.env.NODE_ENV !== 'production') {
      console.warn("Dev mode: Bypassing statement quota check due to missing Firestore permissions.");
      return next();
    }
    console.error("Statement quota check failed", error);
    return res.status(500).json({ error: "Internal server error" });
  }
}

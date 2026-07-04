import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { sensitiveLimiter } from "../middleware/security";
import { adminDb } from "../config/firebase";

const router = Router();

router.post("/upgrade", sensitiveLimiter, authenticate, async (req, res) => {
  const uid = (req as any).user.uid;
  const { plan } = req.body;

  if (!["free", "premium", "elite"].includes(plan)) {
    return res.status(400).json({ error: "Invalid plan" });
  }

  if (plan === "premium" || plan === "elite") {
    return res.status(402).json({ error: "Payment provider is not configured yet. Upgrades are disabled in this environment." });
  }

  try {
    if (adminDb) await adminDb.collection("users").doc(uid).set({
      subscription: {
        plan: "free",
        status: "active",
        currentPeriodEnd: Date.now() + 30 * 24 * 60 * 60 * 1000
      }
    }, { merge: true });
    res.json({ success: true, plan: "free" });
  } catch (error: any) {
    if (error.code === 7 && process.env.NODE_ENV !== 'production') {
      console.warn("Dev mode: Bypassing upgrade check due to missing Firestore permissions (PERMISSION_DENIED).");
      return res.json({ success: true, plan: "free" });
    }
    console.error("Failed to upgrade plan", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;

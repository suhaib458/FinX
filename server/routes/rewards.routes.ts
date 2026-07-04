import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { apiLimiter } from '../middleware/security';
import { adminDb } from '../config/firebase';
import { FieldValue } from 'firebase-admin/firestore';

const router = Router();

router.get("/profile", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const profileRef = adminDb.collection("users").doc(user.uid).collection("rewardProfile").doc("main");
    const docSnap = await profileRef.get();
    
    if (docSnap.exists) {
      return res.json(docSnap.data());
    }

    const newProfile = {
      points: 0,
      lifetimePoints: 0,
      currentStreak: 0,
      longestStreak: 0,
      lastActiveDate: '',
      achievements: []
    };

    await profileRef.set(newProfile);
    res.json(newProfile);
  } catch (error) {
    console.error("Failed to fetch reward profile:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/rewards/activity

router.post("/activity", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  const { type, title, pointsAmount, metadata } = req.body;
  if (!type || !title || typeof pointsAmount !== 'number') {
    return res.status(400).json({ error: "Invalid activity data" });
  }
  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const activityRef = adminDb.collection("users").doc(user.uid).collection("rewardsActivity");
    const newDoc = await activityRef.add({
      type,
      title,
      pointsAmount,
      metadata: metadata || null,
      date: FieldValue.serverTimestamp()
    });
    res.json({ success: true, id: newDoc.id });
  } catch (error) {
    console.error("Failed to record activity:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/rewards/streak

router.post("/streak", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const profileRef = adminDb.collection("users").doc(user.uid).collection("rewardProfile").doc("main");
    const docSnap = await profileRef.get();
    
    if (!docSnap.exists) {
      return res.status(404).json({ error: "Profile not found" });
    }

    const profile = docSnap.data()!;
    const today = new Date().toISOString().split('T')[0];
    
    if (profile.lastActiveDate === today) {
      return res.json({ streakUpdated: false, newStreak: profile.currentStreak });
    }

    let newCurrentStreak = profile.currentStreak;
    let newLongestStreak = profile.longestStreak;

    if (!profile.lastActiveDate) {
      newCurrentStreak = 1;
    } else {
      const lastDate = new Date(profile.lastActiveDate);
      const currentDate = new Date(today);
      const diffTime = Math.abs(currentDate.getTime() - lastDate.getTime());
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays === 1) {
        newCurrentStreak += 1;
      } else {
        newCurrentStreak = 1;
      }
    }

    if (newCurrentStreak > newLongestStreak) {
      newLongestStreak = newCurrentStreak;
    }

    await profileRef.update({
      currentStreak: newCurrentStreak,
      longestStreak: newLongestStreak,
      lastActiveDate: today
    });

    if (newCurrentStreak !== profile.currentStreak) {
      await adminDb.collection("users").doc(user.uid).collection("rewardsActivity").add({
        type: 'streak',
        title: `Achieved ${newCurrentStreak} Day Streak`,
        pointsAmount: 0,
        date: FieldValue.serverTimestamp()
      });
    }

    res.json({ streakUpdated: true, newStreak: newCurrentStreak });
  } catch (error) {
    console.error("Failed to process daily streak:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/rewards/award

router.post("/award", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  const { amount, isPro, reason } = req.body;
  if (typeof amount !== 'number' || typeof isPro !== 'boolean' || !reason) {
    return res.status(400).json({ error: "Invalid award data" });
  }
  
  if (amount < 0 || amount > 1000) {
    return res.status(400).json({ error: "Invalid point amount" });
  }

  const multiplier = isPro ? 2 : 1;
  const finalAmount = amount * multiplier;
  
  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const profileRef = adminDb.collection("users").doc(user.uid).collection("rewardProfile").doc("main");
    
    await adminDb.runTransaction(async (transaction) => {
      const docSnap = await transaction.get(profileRef);
      if (!docSnap.exists) {
        throw new Error("Profile not found");
      }
      const profile = docSnap.data()!;
      const newPoints = (profile.points || 0) + finalAmount;
      const newLifetime = (profile.lifetimePoints || 0) + finalAmount;

      transaction.update(profileRef, {
        points: newPoints,
        lifetimePoints: newLifetime
      });

      const activityRef = adminDb!.collection("users").doc(user.uid).collection("rewardsActivity").doc();
      transaction.set(activityRef, {
        type: 'earn',
        title: reason,
        pointsAmount: finalAmount,
        metadata: { baseAmount: amount, multiplier },
        date: FieldValue.serverTimestamp()
      });
    });

    const docSnap = await profileRef.get();
    res.json({ newPoints: docSnap.data()?.points, earned: finalAmount });
  } catch (error: any) {
    console.error("Failed to award points:", error);
    res.status(500).json({ error: error.message || "Internal server error" });
  }
});

// POST /api/rewards/redeem

router.post("/redeem", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  const { rewardId } = req.body;
  
  const REWARDS_CATALOG = [
    { id: 'careem_10', titleEn: '10% Careem Discount', cost: 100 },
    { id: 'starbucks_coffee', titleEn: 'Free Starbucks Coffee', cost: 300 },
    { id: 'netflix_1m', titleEn: '1 Month Netflix', cost: 1500 },
  ];
  
  const item = REWARDS_CATALOG.find(i => i.id === rewardId);
  if (!item) return res.status(400).json({ error: 'Reward not found' });

  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const profileRef = adminDb.collection("users").doc(user.uid).collection("rewardProfile").doc("main");
    
    await adminDb.runTransaction(async (transaction) => {
      const docSnap = await transaction.get(profileRef);
      if (!docSnap.exists) {
        throw new Error("Profile not found");
      }
      const profile = docSnap.data()!;
      if (profile.points < item.cost) {
        throw new Error("Insufficient points");
      }
      
      const newPoints = profile.points - item.cost;
      transaction.update(profileRef, { points: newPoints });
      
      const activityRef = adminDb!.collection("users").doc(user.uid).collection("rewardsActivity").doc();
      transaction.set(activityRef, {
        type: 'redeem',
        title: `Redeemed ${item.titleEn}`,
        pointsAmount: -item.cost,
        metadata: { rewardId },
        date: FieldValue.serverTimestamp()
      });
    });

    res.json({ success: true });
  } catch (error: any) {
    console.error("Failed to redeem reward:", error);
    res.status(500).json({ error: error.message || "Internal server error" });
  }
});

// POST /api/rewards/achievement

router.post("/achievement", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  const { achievementId, title, pointsAward, isPro } = req.body;
  
  if (!achievementId || !title || typeof pointsAward !== 'number') {
    return res.status(400).json({ error: "Invalid achievement data" });
  }

  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const profileRef = adminDb.collection("users").doc(user.uid).collection("rewardProfile").doc("main");
    
    let isAlreadyUnlocked = false;
    let earned = 0;
    
    await adminDb.runTransaction(async (transaction) => {
      const docSnap = await transaction.get(profileRef);
      if (!docSnap.exists) throw new Error("Profile not found");
      
      const profile = docSnap.data()!;
      if (profile.achievements && profile.achievements.includes(achievementId)) {
        isAlreadyUnlocked = true;
        return;
      }
      
      const updatedAchievements = [...(profile.achievements || []), achievementId];
      
      let newPoints = profile.points || 0;
      let newLifetime = profile.lifetimePoints || 0;
      
      if (pointsAward > 0) {
        const multiplier = isPro ? 2 : 1;
        earned = pointsAward * multiplier;
        newPoints += earned;
        newLifetime += earned;
      }
      
      transaction.update(profileRef, {
        achievements: updatedAchievements,
        points: newPoints,
        lifetimePoints: newLifetime
      });
      
      const achievementActivityRef = adminDb!.collection("users").doc(user.uid).collection("rewardsActivity").doc();
      transaction.set(achievementActivityRef, {
        type: 'achievement',
        title: `Achievement Unlocked: ${title}`,
        pointsAmount: 0,
        date: FieldValue.serverTimestamp()
      });
      
      if (earned > 0) {
        const rewardActivityRef = adminDb!.collection("users").doc(user.uid).collection("rewardsActivity").doc();
        transaction.set(rewardActivityRef, {
          type: 'earn',
          title: `Achievement Reward: ${title}`,
          pointsAmount: earned,
          metadata: { baseAmount: pointsAward, multiplier: isPro ? 2 : 1 },
          date: FieldValue.serverTimestamp()
        });
      }
    });

    if (isAlreadyUnlocked) {
      return res.json({ success: false, reason: "already_unlocked" });
    }
    
    res.json({ success: true });
  } catch (error: any) {
    console.error("Failed to unlock achievement:", error);
    res.status(500).json({ error: error.message || "Internal server error" });
  }
});

// GET /api/analytics/reports

export default router;

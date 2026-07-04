import { auth, db } from './firebase';
import { collection, doc, getDocs, onSnapshot, orderBy, query } from 'firebase/firestore';

export interface RewardProfile {
  points: number;
  lifetimePoints: number;
  currentStreak: number;
  longestStreak: number;
  lastActiveDate: string; // YYYY-MM-DD
  achievements: string[];
}

export interface RewardActivity {
  id: string;
  type: 'earn' | 'redeem' | 'achievement' | 'streak';
  title: string;
  pointsAmount: number;
  date: Date;
  metadata?: any;
}

export interface RewardsCatalogItem {
  id: string;
  titleEn: string;
  titleAr: string;
  cost: number;
  iconType: string;
}

const REWARDS_CATALOG: RewardsCatalogItem[] = [
  { id: 'careem_10', titleAr: 'قسيمة خصم 10% من كريم', titleEn: '10% Careem Discount', cost: 100, iconType: 'gift' },
  { id: 'starbucks_coffee', titleAr: 'قهوة مجانية من ستاربكس', titleEn: 'Free Starbucks Coffee', cost: 300, iconType: 'coffee' },
  { id: 'netflix_1m', titleAr: 'اشتراك Netflix شهري', titleEn: '1 Month Netflix', cost: 1500, iconType: 'lock' },
];

async function apiCall(endpoint: string, method: string = 'GET', body?: any) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("Unauthorized");

  const headers: Record<string, string> = {
    'Authorization': `Bearer ${token}`
  };

  if (body) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(endpoint, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
  }

  return await response.json();
}

export const RewardsService = {
  getRewardsCatalog() {
    return REWARDS_CATALOG;
  },

  async initializeProfile(uid: string): Promise<RewardProfile> {
    // Note: Parameter `uid` is kept for compatibility, but the backend derives uid from the token.
    return apiCall('/api/rewards/profile', 'GET');
  },

  async recordActivity(uid: string, params: Omit<RewardActivity, 'id' | 'date'>) {
    return apiCall('/api/rewards/activity', 'POST', params);
  },

  async processDailyStreak(uid: string, profile: RewardProfile) {
    return apiCall('/api/rewards/streak', 'POST', { profile });
  },

  async awardPoints(uid: string, amount: number, isPro: boolean, reason: string) {
    return apiCall('/api/rewards/award', 'POST', { amount, isPro, reason });
  },

  async redeemReward(uid: string, rewardId: string): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await apiCall('/api/rewards/redeem', 'POST', { rewardId });
      return res;
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  },

  async unlockAchievement(uid: string, achievementId: string, title: string, pointsAward: number, isPro: boolean) {
    try {
      const res = await apiCall('/api/rewards/achievement', 'POST', {
        achievementId, title, pointsAward, isPro
      });
      return res.success;
    } catch (e: any) {
      console.warn("Failed to unlock achievement", e.message);
      return false;
    }
  },

  subscribeToProfile(uid: string, callback: (profile: RewardProfile) => void) {
    // Real-time updates via client SDK are explicitly allowed for reading by Firestore rules
    const profileRef = doc(db, `users/${uid}/rewardProfile/main`);
    return onSnapshot(profileRef, (doc) => {
      if (doc.exists()) {
        callback(doc.data() as RewardProfile);
      }
    });
  },

  async getHistory(uid: string): Promise<RewardActivity[]> {
    // Reading own data is allowed via Firestore rules
    const ref = collection(db, `users/${uid}/rewardsActivity`);
    const q = query(ref, orderBy('date', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        date: data.date?.toDate ? data.date.toDate() : new Date(data.date) // Handle serverTimestamp or raw strings safely
      } as RewardActivity;
    });
  }
};

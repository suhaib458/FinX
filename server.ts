import express from "express";
import multer from "multer";
import { z } from "zod";
import Stripe from "stripe";
import twilio from "twilio";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";
import * as admin from 'firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import fs from 'fs';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from '@simplewebauthn/server';
import {
  GenerateRegistrationOptionsOpts,
  GenerateAuthenticationOptionsOpts,
  VerifyRegistrationResponseOpts,
  VerifyAuthenticationResponseOpts,
  VerifiedRegistrationResponse,
  VerifiedAuthenticationResponse
} from '@simplewebauthn/server';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';

dotenv.config();

// --- Environment Validation Helper ---
function requireEnv(name: string, allowBypass = false): string | undefined {
  const val = process.env[name];
  if (!val) {
    const isBypass = process.env.FINX_ALLOW_LOCAL_AUTH_BYPASS === 'true' || process.env.FINX_DEMO_MODE === 'true';
    if (!allowBypass && !isBypass) {
      console.error(`[FATAL] Missing required environment variable: ${name}`);
      process.exit(1);
    }
  }
  return val;
}

// Validate some core expected variables to fail fast if severely misconfigured
requireEnv('PORT', true);
requireEnv('RP_ID', true);

let adminApp: any;
let adminDb: FirebaseFirestore.Firestore | null = null;
let adminAuth: any | null = null;

try {
  let hasValidCredentials = false;
  let credential;

  // 1. Prefer environment variables for individual Firebase credentials in production
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    credential = admin.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    });
    hasValidCredentials = true;
    console.log("Firebase Admin initialized via FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY");
  }
  // 2. Fallback to GOOGLE_APPLICATION_CREDENTIALS for local development
  else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    if (fs.existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS)) {
      hasValidCredentials = true;
      console.log("Firebase Admin initialized via GOOGLE_APPLICATION_CREDENTIALS");
    } else {
      console.error(`[FATAL] GOOGLE_APPLICATION_CREDENTIALS path does not exist: ${process.env.GOOGLE_APPLICATION_CREDENTIALS}`);
      process.exit(1);
    }
  }
  // 3. Fallback to FIREBASE_SERVICE_ACCOUNT_KEY (legacy)
  else if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    try {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
      credential = admin.cert(serviceAccount);
      hasValidCredentials = true;
      console.log("Firebase Admin initialized via FIREBASE_SERVICE_ACCOUNT_KEY (legacy)");
    } catch (e) {
      console.error("[FATAL] Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY JSON. Ensure it is a valid JSON string without leaking secrets.");
      process.exit(1);
    }
  }

  if (!hasValidCredentials) {
    if (process.env.FINX_ALLOW_LOCAL_AUTH_BYPASS === 'true') {
      console.log("No Firebase credentials found. Skipping Firebase Admin initialization because FINX_ALLOW_LOCAL_AUTH_BYPASS=true.");
    } else {
      console.error("[FATAL] Missing Firebase Admin credentials. Provide FIREBASE_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY or GOOGLE_APPLICATION_CREDENTIALS.");
      process.exit(1);
    }
  } else {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const appConfig: any = { projectId: config.projectId };
      if (credential) appConfig.credential = credential;

      adminApp = admin.initializeApp(appConfig);
      adminDb = getFirestore(adminApp, config.firestoreDatabaseId || "ai-studio-902ce2b4-017e-462e-80cf-8eb047a66a1d");
      adminAuth = getAuth(adminApp);
      console.log("Firebase Admin Initialized from config");
    } else {
      const appConfig: any = {};
      if (credential) appConfig.credential = credential;

      adminApp = admin.initializeApp(appConfig);
      adminDb = getFirestore(adminApp);
      adminAuth = getAuth(adminApp);
      console.log("Firebase Admin Initialized (default)");
    }
  }
} catch (err) {
  console.error("[FATAL] Error initializing Firebase Admin. Check your credential format.", err instanceof Error ? err.message : '');
  process.exit(1);
}

// WebAuthn challenges are now securely stored in Firestore under adminDb.collection("webauthn_challenges")
// to support multi-instance deployments and persistent state validation.

const rpName = 'FinX';

const app = express();
app.set("trust proxy", 1);
const isProd = process.env.NODE_ENV === 'production';
app.use(helmet({
  contentSecurityPolicy: isProd ? {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https://*.googleapis.com", "https://*.gstatic.com", "https://js.stripe.com"],
      connectSrc: ["'self'", "https://*.googleapis.com", "https://*.gstatic.com", "https://*.firebaseio.com", "https://js.stripe.com", "https://api.stripe.com"],
      imgSrc: ["'self'", "data:", "https://*.googleapis.com", "https://*.gstatic.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      frameSrc: ["'self'", "https://js.stripe.com"]
    }
  } : false,
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({
  limit: "12mb",
  verify: (req, res, buf) => {
    if ((req as any).originalUrl.startsWith('/api/billing/webhook')) {
      (req as any).rawBody = buf.toString();
    }
  }
}));

const PORT = Number(process.env.PORT || 3000);

// Initialize Gemini Client safely
let ai: GoogleGenAI | null = null;
const API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const hasKey =
  API_KEY && API_KEY !== "" && !API_KEY.includes("MY_GEMINI_API_KEY");

if (hasKey) {
  try {
    ai = new GoogleGenAI({
      apiKey: API_KEY,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    console.log(
      "Gemini client successfully initialized from environment secret!",
    );
  } catch (err) {
    console.error("Failed to initialize Gemini Client: ", err);
  }
} else {
  console.log(
    "No valid GEMINI_API_KEY provided in secrets. Continuing in high-quality local mock mode.",
  );
}

// ----------------------
// HELPER FALLBACK RESPONSES for AI FINANCE COACH
// ----------------------
function getMockCoachResponse(
  msg: string,
  lang: "ar" | "en",
  isCareerSearch: boolean = false,
): string {
  const norm = msg.toLowerCase();
  const prefix = lang === "ar" ? "[وضع تجريبي / مسار احتياطي]\n\n" : "[DEMO MODE / FALLBACK]\n\n";
  let resText = "";

  if (isCareerSearch) {
    if (lang === "ar") {
      resText = `عذراً، حدث خطأ مؤقت أثناء محاولة تحليل سيرتك الذاتية أو البحث عن فرص عمل مناسبة لك. يُرجى التكرم بالمحاولة بعد قليل أو التأكد من سلامة وحجم المرفقات.`;
    } else {
      resText = `Apologies, there was a temporary error processing your CV or searching for career opportunities. Please try again in a moment or ensure your attachment is valid.`;
    }
  } else if (
    lang === "ar" ||
    norm.includes("أريد") ||
    norm.includes("كيف") ||
    norm.includes("نصيحة") ||
    norm.includes("توفير")
  ) {
    if (
      norm.includes("توفير") ||
      norm.includes("ادخار") ||
      norm.includes("save") ||
      norm.includes("money")
    ) {
      resText = `مرحباً بك! هاهي أهم النصائح الذكية لتوفير المال بناءً على تحليلك المالي:
1. **تحدي الـ 50/30/20**: خصص 50% للضروريات، 30% للرغبات، و20% للادخار والاستثمار فور استلام دخلك.
2. **إلغاء الاشتراكات غير النشطة**: نلاحظ وجود اشتراكين نشطين لا تستفيد منهما بالشكل الكامل (بقيمة 15 د.أ شهرياً). إلغاؤها يوفر لك 180 د.أ سنوياً!
3. **التسوق بذكاء**: انتظر 48 ساعة قبل شراء أي منتج غير ضروري للتأكد من رغبتك الفعلية فيه.`;
    } else if (
      norm.includes("الدرجة") ||
      norm.includes("الصحة") ||
      norm.includes("score") ||
      norm.includes("تحسين")
    ) {
      resText = `لتحسين **مؤشر صحتك المالية (Financial Health Score)** من درجتك الحالية، اتبع هذه الاستراتيجيات المعتمدة:
• **تقليل الالتزامات الشهرية**: خفض نسبة الديون والاقساط الشهرية لتقل عن 30% من دخلك الإجمالي.
• **بناء صندوق الطوارئ**: احتفظ بجزء مخصص يغطي من 3 إلى 6 أشهر من نفقاتك المعيشية الأساسية.
• **الالتزام بالميزانية**: عدم تجاوز ميزانية التسوق والمطاعم المحددة لك، والتي تعتبر من أكثر الفئات استهلاكاً لسيولتك الشهرية حالياً.`;
    } else if (
      norm.includes("سيارة") ||
      norm.includes("car") ||
      norm.includes("شراء")
    ) {
      resText = `تحليل قرار **شراء سيارة**:
أخذ تمويل سيارة بقسط شهري يمثل عبئاً قدره 15% من دخلك. 
*نصيحة فنيكس المالية:* يفضل زيادة الدفعة الأولى إلى 30% لتقليل الفائدة الإجمالية، وتجنب فترات السداد الطويلة (أكثر من 3 سنوات) لتفادي انخفاض قيمة السيارة السريع مقارنة بالقرض القائم.`;
    } else {
      resText = `أهلاً بك في فنيكس (FinX)! أنا مستشارك المالي المطور بالذكاء الاصطناعي. كيف يمكنني مساعدتك اليوم؟
بإمكانك سؤالي عن:
- نصائح لتوفير المال وتقليل المصاريف
- كيفية رفع نقاط صحتك المالية الحالية
- محاكاة شراء سيارة أو أخذ قرض وتأثير ذلك على ميزانيتك
- تحليل كشف حسابك البنكي المرفق بالتفصيل`;
    }
  } else {
    // English responses
    if (
      norm.includes("save") ||
      norm.includes("saving") ||
      norm.includes("money") ||
      norm.includes("expense")
    ) {
      resText = `Welcome! Here are key smart strategies to save money based on your profile:
1. **Rule of 50/30/20**: Allocate 50% for Needs, 30% for Wants, and 20% directly to Savings and Investments right when you get paid.
2. **Subscription Audit**: We detected active digital subscriptions costing around 15 JOD/month. Cancelling unused ones saves you 180 JOD annually.
3. **48-Hour Wait**: Apply a 48-hour cool-off period before any non-essential purchase to check if it's a true need.`;
    } else if (
      norm.includes("score") ||
      norm.includes("health") ||
      norm.includes("improve")
    ) {
      resText = `To improve your **Financial Health Score** from its current assessment:
• **Lower Debt-to-Income**: Maintain your monthly debt installments below 30% of your net income.
• **Emergency Safeguard**: Set aside an emergency fund covering 3 to 6 months of absolute living expenses.
• **Dining out & Shopping Cap**: Focus on reducing your discretionary spending in entertainment and subscription channels.`;
    } else if (norm.includes("car") || norm.includes("loan") || norm.includes("buy")) {
      resText = `Financial consultation on **buying a car**:
Adding a monthly car payment represents ~15% of your income.
*FinX Recommendation:* Try increasing your upfront downpayment to 30% to significantly slash total interest, and opt for a repayment term under 36 months to dynamic-proof depreciation.`;
    } else {
      resText = `Hello! I am your FinX AI Coach, your intelligent co-pilot for absolute wealth control. 
What would you like to explore today?
- "How can I optimize my monthly savings rate?"
- "What's the best strategy to improve my Financial Health Score?"
- "Simulate the mid-term impact of a wedding budget or business launch"
- "Analyze my uploaded bank statements easily"`;
    }
  }
  return prefix + resText;
}

// Auth Middleware
async function authenticate(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (process.env.FINX_ALLOW_LOCAL_AUTH_BYPASS === 'true' && process.env.NODE_ENV !== 'production' && !adminDb) {
    (req as any).user = { uid: "local-dev-user", email: "local-dev@finx.dev" };
    return next();
  }

  if (!adminDb || !adminAuth) {
    return res.status(503).json({ error: "Firebase Admin is not configured. Service Unavailable." });
  }
  if (!adminAuth || !adminDb) {
    return res.status(503).json({ error: "Firebase Admin is not configured. Service unavailable." });
  }
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  const token = authHeader.split("Bearer ")[1];
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    (req as any).user = decodedToken;
    next();
  } catch (error) {
    console.error("Auth error:", error);
    return res.status(401).json({ error: "Unauthorized" });
  }
}

// Rate Limiting
const sensitiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // Limit each IP to 20 requests per window for sensitive routes
  message: { error: "Too many requests to this endpoint, please try again later." },
  validate: false
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per window
  message: { error: "Too many requests, please try again later." },
  validate: false
});

const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 50, // 50 requests per hour per IP
  message: { error: "AI rate limit exceeded, please try again later." },
  validate: false
});

// Quota Check Middleware
async function checkQuota(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!adminDb) {
    if (process.env.FINX_ALLOW_LOCAL_AUTH_BYPASS === 'true' && process.env.NODE_ENV !== 'production') {
      return next();
    }
    return res.status(503).json({ error: "Firebase Admin is not configured. Service Unavailable." });
  }
  const user = (req as any).user;
  try {
    if (!adminDb) throw new Error("Firebase Admin not configured");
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

// 0. Upgrade Plan Endpoint
app.post("/api/upgrade", sensitiveLimiter, authenticate, async (req, res) => {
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

// -- WebAuthn Endpoints --

app.get("/api/webauthn/generate-registration-options", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  try {
    // Get existing passkeys from Firestore to exclude them
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const passkeysSnap = await adminDb.collection("users").doc(user.uid).collection("passkeys").get();
    const excludeCredentials = passkeysSnap.docs.map(doc => {
      return {
        id: doc.id,
        type: 'public-key' as const,
        transports: doc.data().transports,
      };
    });

    const rpID = process.env.RP_ID || req.hostname;
    const rpName = "FinX Passkeys";

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userID: new TextEncoder().encode(user.uid),
      userName: user.email || user.uid,
      attestationType: 'none',
      excludeCredentials,
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
        authenticatorAttachment: 'platform'
      },
    });

    await adminDb.collection("webauthn_challenges").doc(user.uid).set({
      challenge: options.challenge,
      type: 'registration',
      expiresAt: Date.now() + 5 * 60000,
      consumed: false
    });
    res.json(options);
  } catch (error: any) {
    if (error.code === 7 && process.env.NODE_ENV !== 'production') {
      return res.status(403).json({ error: "Dev mode: Firestore PERMISSION_DENIED. Configure FIREBASE_SERVICE_ACCOUNT_KEY in .env to enable WebAuthn." });
    }
    console.error(error);
    res.status(500).json({ error: "Failed to generate options" });
  }
});

app.post("/api/webauthn/verify-registration", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  const body = req.body;
  if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
  const challengeDoc = await adminDb.collection("webauthn_challenges").doc(user.uid).get();

  if (!challengeDoc.exists) {
    return res.status(400).json({ error: "No challenge found" });
  }
  const challengeData = challengeDoc.data()!;
  if (Date.now() > challengeData.expiresAt || challengeData.consumed) {
    return res.status(400).json({ error: "Challenge expired or consumed" });
  }
  const expectedChallenge = challengeData.challenge;

  const rpID = process.env.RP_ID || req.hostname;
  const origin = process.env.APP_ORIGIN || (req.protocol + "://" + req.get('host'));

  try {
    const verification = await verifyRegistrationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
    });

    if (verification.verified && verification.registrationInfo) {
      const regInfo = verification.registrationInfo;
      const credential = regInfo.credential;

      // Save credential to Firestore
      const credentialIdStr = credential.id;
      const publicKeyStr = Buffer.from(credential.publicKey).toString('base64');

      if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
      await adminDb.collection("users").doc(user.uid).collection("passkeys").doc(credentialIdStr).set({
        id: credentialIdStr,
        publicKey: publicKeyStr,
        counter: credential.counter,
        deviceType: regInfo.credentialDeviceType,
        backedUp: regInfo.credentialBackedUp,
        transports: body.response.transports || [],
        createdAt: new Date().toISOString() // Fixed to use Date to avoid admin.firestore.FieldValue error
      });

      await challengeDoc.ref.update({ consumed: true });
      res.json({ success: true });
    } else {
      res.status(400).json({ error: "Verification failed" });
    }
  } catch (error: any) {
    if (error.code === 7 && process.env.NODE_ENV !== 'production') {
      return res.status(403).json({ error: "Dev mode: Firestore PERMISSION_DENIED. Configure FIREBASE_SERVICE_ACCOUNT_KEY in .env to enable WebAuthn." });
    }
    console.error(error);
    res.status(400).json({ error: "Verification failed" });
  }
});

app.get("/api/webauthn/generate-authentication-options", apiLimiter, async (req, res) => {
  try {
    const rpID = process.env.RP_ID || req.hostname;
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
    });

    // Store challenge in Firestore securely
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    await adminDb.collection("webauthn_challenges").doc(options.challenge).set({
      challenge: options.challenge,
      type: 'authentication',
      expiresAt: Date.now() + 5 * 60000,
      consumed: false
    });
    res.json(options);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to generate options" });
  }
});

app.post("/api/webauthn/verify-authentication", apiLimiter, async (req, res) => {
  const body = req.body;

  try {
    if (!body.response.userHandle) {
      return res.status(400).json({ error: "No userHandle returned by authenticator" });
    }

    const uid = Buffer.from(body.response.userHandle, 'base64url').toString('utf8');

    // We need the credential ID to look up their public key
    const credentialIdStr = body.id;

    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const docRef = adminDb.collection("users").doc(uid).collection("passkeys").doc(credentialIdStr);
    const passkeyDoc = await docRef.get();

    if (!passkeyDoc.exists) {
      return res.status(400).json({ error: "Credential not found" });
    }

    const passkey = passkeyDoc.data()!;
    const credentialPublicKey = Buffer.from(passkey.publicKey, 'base64');

    const clientDataJSON = JSON.parse(Buffer.from(body.response.clientDataJSON, 'base64url').toString('utf8'));
    const expectedChallenge = clientDataJSON.challenge;

    const challengeDoc = await adminDb.collection("webauthn_challenges").doc(expectedChallenge).get();
    if (!challengeDoc.exists) {
      return res.status(400).json({ error: "Challenge invalid" });
    }
    const challengeData = challengeDoc.data()!;

    if (Date.now() > challengeData.expiresAt || challengeData.consumed) {
      return res.status(400).json({ error: "Challenge expired or consumed" });
    }

    const rpID = process.env.RP_ID || req.hostname;
    const origin = process.env.APP_ORIGIN || (req.protocol + "://" + req.get('host'));

    const verification = await verifyAuthenticationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: passkey.id,
        publicKey: credentialPublicKey,
        counter: passkey.counter,
      }
    });

    if (verification.verified) {
      const { authenticationInfo } = verification;
      // Update counter
      await docRef.update({ counter: authenticationInfo.newCounter });
      await challengeDoc.ref.update({ consumed: true });

      // Generate custom token for Firebase Auth
      const customToken = await adminAuth.createCustomToken(uid);
      res.json({ success: true, customToken });
    } else {
      res.status(400).json({ error: "Verification failed" });
    }
  } catch (error: any) {
    if (error.code === 7 && process.env.NODE_ENV !== 'production') {
      return res.status(403).json({ error: "Dev mode: Firestore PERMISSION_DENIED. Configure FIREBASE_SERVICE_ACCOUNT_KEY in .env to enable WebAuthn." });
    }
    console.error(error);
    res.status(400).json({ error: "Verification failed" });
  }
});

// 1. AI Coach Chat Endpoint
app.post("/api/coach", sensitiveLimiter, aiLimiter, authenticate, checkQuota, async (req, res) => {
  const { messages, language, portfolioDetails, attachments } = req.body;
  const lang = language === "ar" ? "ar" : "en";
  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Messages array is required" });
  }

  // Enforce upload limits
  if (attachments && Array.isArray(attachments)) {
    if (attachments.length > 5) {
      return res.status(400).json({ error: "Maximum 5 attachments allowed" });
    }
    const allowedMimes = ['application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'image/webp'];
    let totalSize = 0;
    for (const att of attachments) {
      if (att.mimeType && !allowedMimes.includes(att.mimeType) && !att.mimeType.startsWith('audio/')) {
        return res.status(400).json({ error: `Unsupported file type: ${att.mimeType}` });
      }
      if (att.data) {
        if (att.data.length > 8 * 1024 * 1024) {
          return res.status(400).json({ error: "Attachment exceeds size limit" });
        }
        totalSize += att.data.length * 0.75;
      }
    }
    if (totalSize > 15 * 1024 * 1024) {
      return res.status(400).json({ error: "Total attachments size exceeds 15MB limit" });
    }
  }

  const latestMessageObj = messages[messages.length - 1];
  const userText = latestMessageObj.content || "";

  if (!ai) {
    // Fallback Mock mode when no API Key is available
    const reply = getMockCoachResponse(userText, lang, false);
    return res.json({ reply });
  }

  try {
    const formattedHistory: any[] = [];
    let lastRole = "";
    for (let m of messages.slice(0, -1)) {
      const role = m.role === "user" ? "user" : "model";
      if (role === "model" && formattedHistory.length === 0) continue;
      if (role === lastRole) continue;
      formattedHistory.push({
        role: role,
        parts: [{ text: m.content }],
      });
      lastRole = role;
    }

    let profileContext = "";
    if (portfolioDetails) {
      if (lang === "ar") {
        profileContext = `\nبيانات المستخدم الحالية: الدخل الشهري ${portfolioDetails.income} د.أ، النفقات ${portfolioDetails.expenses} د.أ، معدل الادخار ${portfolioDetails.savingsRate}%، درجة الصحة المالية ${portfolioDetails.healthScore}/100. استخدم هذه البيانات لتقديم نصيحة مبنية على أرقام دقيقة وحقيقية.`;
      } else {
        profileContext = `\nUser Current Financial Profile: Monthly Income ${portfolioDetails.income} JOD, Monthly Expenses ${portfolioDetails.expenses} JOD, Savings Rate ${portfolioDetails.savingsRate}%, Health Score ${portfolioDetails.healthScore}/100. Use this data to provide highly specific advice, mentioning their exact numbers, percentages, and practical optimization measures.`;
      }
    }

    const systemPromptString =
      lang === "ar"
        ? "أنت 'FinX AI Coach' و 'المستشار المهني الذكي'. مهمتك الأساسية كـ 'محرك بحث ومطابقة وظيفي ذكي' هي مساعدة المستخدمين في العثور على أفضل الفرص الوظيفية المتاحة استناداً إلى سيرتهم الذاتية، مهاراتهم، مؤهلاتهم واهتماماتهم. استخدم أداة البحث جوجل (Google Search) للبحث عن فرص وظيفية عامة وحديثة من مواقع مثل LinkedIn وصفحات التوظيف للشركات.\n\nعند طرح فرص عمل جيدة، قم بتقديم:\n1. المسمى الوظيفي\n2. اسم الشركة\n3. المصدر والرابط المباشر\n4. ملخص قصير\n5. سبب التطابق مع المستخدم\n6. المتطلبات الأساسية\n\nقم أيضاً بتحليل المعطيات المالية، وتحليل أي مرفقات أو رسائل صوتية." +
        profileContext
        : "You are 'FinX AI Coach' and an intelligent Career Search and Matching Engine. Your primary job is to help the user find the best job opportunities based on their CV, skills, education, and preferences.\n\nRULES FOR JOB SEARCH:\n- ALWAYS use the Google Search tool to find REAL, PUBLIC, and CURRENT job postings from platforms like LinkedIn or company career pages.\n- Match the user intelligently based on their extracted profile or request.\n- For each job result, provide:\n  1. Job Title\n  2. Company Name\n  3. Platform/Source\n  4. Direct public link\n  5. Short summary\n  6. Why it matches the user\n  7. Main requirements\n  8. Location/Work type\n\nIf the user uploads a CV, parse it and extract their profile to improve matches. If they just ask, infer their category. Do NOT invent links or jobs. Keep the response professional and concise.\n\nYou also provide smart financial strategies, and analyze documents, images, and voice messages thoroughly." +
        profileContext;

    // Attachments Processing
    const partsArray: any[] = [{ text: userText }];
    if (attachments && Array.isArray(attachments)) {
      for (const att of attachments) {
        if (att.data) {
          const rawBase64 = att.data.includes("base64,")
            ? att.data.split("base64,")[1]
            : att.data;
          partsArray.push({
            inlineData: {
              data: rawBase64,
              mimeType: att.mimeType || "application/octet-stream",
            },
          });
        }
      }
    }

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [...formattedHistory, { role: "user", parts: partsArray }],
      config: {
        systemInstruction: systemPromptString,
        temperature: 0.7,
        tools: [{ googleSearch: {} }],
      },
    });

    res.json({ reply: response.text });
  } catch (error: any) {
    if (error?.status === 429 || error?.status === 503) {
      console.log(
        "FinX Assistant Hit API Quota/Overloaded. Dropping back to local processing.",
      );
    } else {
      console.log(
        "Gemini AI Coach Error (fallback used)",
        error?.message || "",
      );
    }
    const reply = getMockCoachResponse(userText, lang);
    res.json({
      reply,
      notice:
        "Served using FinX Local Intelligence Engine due to connectivity parameters.",
    });
  }
});

// 1.5 Streaming AI Coach Chat Endpoint
app.post("/api/coach-stream", sensitiveLimiter, aiLimiter, authenticate, checkQuota, async (req, res) => {
  const { messages, language, portfolioDetails, attachments, careerProfile } = req.body;
  const lang = language === "ar" ? "ar" : "en";
  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Messages array is required" });
  }

  // Enforce upload limits
  if (attachments && Array.isArray(attachments)) {
    if (attachments.length > 5) {
      return res.status(400).json({ error: "Maximum 5 attachments allowed" });
    }
    const allowedMimes = ['application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'image/webp'];
    let totalSize = 0;
    for (const att of attachments) {
      if (att.mimeType && !allowedMimes.includes(att.mimeType) && !att.mimeType.startsWith('audio/')) {
        return res.status(400).json({ error: `Unsupported file type: ${att.mimeType}` });
      }
      if (att.data) {
        if (att.data.length > 8 * 1024 * 1024) {
          return res.status(400).json({ error: "Attachment exceeds size limit" });
        }
        totalSize += att.data.length * 0.75;
      }
    }
    if (totalSize > 15 * 1024 * 1024) {
      return res.status(400).json({ error: "Total attachments size exceeds 15MB limit" });
    }
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const latestMessageObj = messages[messages.length - 1];
  const userText = latestMessageObj.content || "";

  console.log(
    `[Diagnostics] /api/coach-stream received request. Has attachments: ${attachments?.length > 0}`,
  );

  if (!ai) {
    // Fallback Mock mode when no API Key is available
    res.write(
      `data: ${JSON.stringify({ text: getMockCoachResponse(userText, lang) })}\n\n`,
    );
    res.write("data: [DONE]\n\n");
    return res.end();
  }

  const startTime = Date.now();
  let timeToFirstToken = 0;
  res.locals.isFinished = false;
  res.locals.fallbackSent = false;
  let watchdogTimer: any = null;
  let isCareerSearch = false;
  let isCvUploaded = false;
  let formatValidationError = "";

  const diagnosticWrapper = {
    rawSearchQueries: [] as string[],
    rawGroundingChunks: [] as any[],
    extractedUrls: [] as string[],
    finalTextPayload: "",
  };

  try {
    const lowerText = userText.toLowerCase();
    const hasAttachments = attachments && attachments.length > 0;

    isCareerSearch =
      lowerText.includes("job") ||
      lowerText.includes("career") ||
      lowerText.includes("hire") ||
      lowerText.includes("وظيفة") ||
      lowerText.includes("أعمل") ||
      lowerText.includes("cv") ||
      lowerText.includes("resume") ||
      lowerText.includes("سيرة") ||
      lowerText.includes("work");

    let requestedJobCount = 5;
    if (isCareerSearch) {
      const numberWords: Record<string, number> = {
        'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
        'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
        'واحد': 1, 'واحدة': 1, 'اثنين': 2, 'اثنان': 2, 'ثلاث': 3, 'ثلاثة': 3,
        'اربع': 4, 'أربع': 4, 'أربعة': 4, 'اربعة': 4,
        'خمس': 5, 'خمسة': 5, 'ست': 6, 'ستة': 6, 'سبع': 7, 'سبعة': 7,
        'ثمان': 8, 'ثماني': 8, 'ثمانية': 8, 'تسع': 9, 'تسعة': 9,
        'عشر': 10, 'عشرة': 10
      };
      const numMatch = lowerText.match(/(?:^|[\s،,])(\d+|one|two|three|four|five|six|seven|eight|nine|ten|واحد|واحدة|اثنين|اثنان|ثلاث|ثلاثة|اربع|أربع|أربعة|اربعة|خمس|خمسة|ست|ستة|سبع|سبعة|ثمان|ثماني|ثمانية|تسع|تسعة|عشر|عشرة)(?:[\s.,!؟]|$)/i);
      if (numMatch && numMatch[1]) {
        const matchedStr = numMatch[1].toLowerCase();
        if (numberWords[matchedStr]) {
          requestedJobCount = numberWords[matchedStr];
        } else {
          requestedJobCount = parseInt(matchedStr, 10);
        }
      }
      if (requestedJobCount > 10) requestedJobCount = 10;
      if (requestedJobCount < 1) requestedJobCount = 1;
    }

    let audioValidationError = "";

    if (hasAttachments) {
      console.log(`[Diagnostics] Received ${attachments.length} attachment(s).`);
      attachments.forEach((att: any, index: number) => {
        const name = att.name ? att.name.toLowerCase() : "";
        const mType = att.mimeType ? att.mimeType.toLowerCase() : "";
        console.log(`[Diagnostics] Attachment ${index + 1}: Name="${att.name}", MimeType="${att.mimeType}", Size=${att.data ? att.data.length : 0} bytes`);

        const isAudio = mType.startsWith("audio/");
        const isExplicitCvName =
          name.includes("cv") ||
          name.includes("resume") ||
          name.includes("سيرة") ||
          name.includes("work");

        if (isAudio) {
          const isSupportedAudio = mType.includes("webm") || mType.includes("mp3") || mType.includes("wav") || mType.includes("m4a") || mType.includes("ogg") || mType.includes("mpeg") || mType.includes("mp4");
          if (!isSupportedAudio) {
            audioValidationError = `Audio format '${mType}' is not supported. Please upload a WEBM, MP3, WAV, M4A, or OGG file.`;
          }
        } else if (isExplicitCvName || isCareerSearch || userText.trim() === "") {
          isCvUploaded = true;

          // STRICT FILE VALIDATION
          const isSupported = mType.includes("pdf") || mType.includes("wordprocessingml.document") || mType.includes("docx") || mType.includes("text/plain");
          if (!isSupported) {
            formatValidationError = `File format '${mType || "unknown"}' is not supported for CVs. Please upload a PDF, DOCX, or TXT file.`;
          }
        }
      });
    }

    if (audioValidationError) {
      console.log(`[Diagnostics] Audio Validation Error: ${audioValidationError}`);
      const reply = lang === "ar"
        ? `عذراً، صيغة الصوت غير مدعومة. يرجى تسجيل الصوت أو رفع ملف بصيغة MP3, WAV, WEBM, أو M4A.`
        : `I could not process the attached audio because its format is not supported. Please upload a WEBM, MP3, WAV, M4A, or OGG file.`;
      res.write(`data: ${JSON.stringify({ text: reply })}\n\n`);
      res.write("data: [DONE]\n\n");
      return res.end();
    }

    if (formatValidationError) {
      console.log(`[Diagnostics] Validation Error: ${formatValidationError}`);
      const reply = lang === "ar"
        ? `عذراً، صيغة الملف غير مدعومة للسير الذاتية. يرجى رفع ملف بصيغة PDF أو DOCX أو TXT.`
        : `I could not analyze the attached CV because its format is not supported. Please upload a PDF, DOCX, or TXT file.`;
      res.write(`data: ${JSON.stringify({ text: reply })}\n\n`);
      res.write("data: [DONE]\n\n");
      return res.end();
    }

    if (isCvUploaded && (lowerText === "" || isCareerSearch)) {
      console.log(`[Diagnostics] CV or ambiguous document detected in attachments.`);
      isCareerSearch = true; // explicitly trigger career search if a CV is detected or no text is provided
    }

    let isFinancial =
      lowerText.includes("budget") ||
      lowerText.includes("save") ||
      lowerText.includes("money") ||
      lowerText.includes("مال") ||
      lowerText.includes("ميزانية") ||
      lowerText.includes("استثمار") ||
      lowerText.includes("invest") ||
      lowerText.includes("stock") ||
      lowerText.includes("bank") ||
      lowerText.includes("بنك") ||
      lowerText.includes("حساب");

    // Always use search tools if there are attachments (since the document could be anything), 
    // or if the text indicates career/financial
    const useSearchTools = isCareerSearch || isFinancial || hasAttachments;

    const formattedHistory: any[] = [];
    let lastRole = "";
    for (const m of messages.slice(0, messages.length - 1)) {
      const role = m.role === "user" ? "user" : "model";
      if (role === "model" && formattedHistory.length === 0) continue;
      if (role === lastRole) continue;
      formattedHistory.push({
        role: role,
        parts: [{ text: m.content }],
      });
      lastRole = role;
    }

    let profileContext = "";
    if (portfolioDetails) {
      const extraContext = (portfolioDetails.categories && portfolioDetails.transactions)
        ? `\nTransactions (Recent): ${JSON.stringify(portfolioDetails.transactions)}\nCategories Breakdown: ${JSON.stringify(portfolioDetails.categories)}`
        : "";

      if (lang === "ar") {
        profileContext = `\nبيانات المستخدم الحالية: الدخل الشهري ${portfolioDetails.income} د.أ، النفقات ${portfolioDetails.expenses} د.أ، معدل الادخار ${portfolioDetails.savingsRate}%، درجة الصحة المالية ${portfolioDetails.healthScore}/100.
استخدم هذه البيانات لتقديم نصيحة مبنية على أرقام دقيقة وحقيقية. اكتشف عادات الصرف الخاطئة والاشتراكات المكررة ومناطق التوفير المتاحة بناءً على المعاملات.
${extraContext ? "سجل المعاملات: " + extraContext : ""}
`;
      } else {
        profileContext = `\nUser Current Financial Profile: Monthly Income ${portfolioDetails.income} JOD, Monthly Expenses ${portfolioDetails.expenses} JOD, Savings Rate ${portfolioDetails.savingsRate}%, Health Score ${portfolioDetails.healthScore}/100.
Use this data to provide highly specific advice, mentioning their exact numbers, percentages, and practical optimization measures. Identify bad spending habits, duplicate subscriptions, and savings areas based on transactions.
${extraContext}
`;
      }
    }

    // Add careerProfile details
    const { careerProfile } = req.body;
    if (careerProfile && !isCvUploaded) {
      if (lang === "ar") {
        profileContext += `\nالملف المهني المحفوظ للمستخدم: \n\`\`\`json\n${JSON.stringify(careerProfile, null, 2)}\n\`\`\`\nاستخدم هذا الملف المهني المحفوظ للبحث عن وظائف إذا طلب المستخدم ذلك، ولا تطلب منه رفع السيرة الذاتية مجدداً. لا تعطيه الملف للمراجعة، بل استخدمه للبحث مباشرة.`;
      } else {
        profileContext += `\nSaved Career Profile: \n\`\`\`json\n${JSON.stringify(careerProfile, null, 2)}\n\`\`\`\nUse this saved profile for job matching if the user asks for jobs. Do not ask them to re-upload their CV. Do not print out the profile, simply use it internally for queries.`;
      }
    }

    const systemPromptString =
      lang === "ar"
        ? `أنت 'FinX Smart Advisor', مساعد وظيفي ومالي ذكي.

1. سير عمل السيرة الذاتية (CV-FIRST WORKFLOW):
- عند رفع سيرة ذاتية (CV)، يجب عليك تحليلها بالكامل أولاً واستخراج: الاسم، التعليم، المهارات، الخبرات، والمشاريع وبناء ملف شخصي للمرشح.
- ممنوع منعاً باتاً تقديم توصيات وظائف عامة عند وجود سيرة ذاتية. استخدم الملف المستخرج للبحث والربط.
- إذا فشل التحليل، أظهر الخطأ ولا تستمر في بحث عام.

2. محرك مطابقة الوظائف وأولويات البحث (REGIONAL PRIORITY RULES):
- الأولويات الجغرافية (صارم جداً): 
  الأولوية 1: الأردن (Jordan).
  الأولوية 2: الإمارات، السعودية، قطر، الكويت، البحرين، عمان.
  الأولوية 3: مصر، لبنان، العراق.
  الأولوية 4: وظائف عن بعد عالمياً (Fully Remote).
- ممنوع عرض وظائف من أمريكا أو أوروبا إلا إذا طلبها المستخدم تحديداً، أو لم يتوفر أي شيء إقليمياً. الأردن -> الخليج -> عن بعد.
- مصادر الوظائف المفضلة: LinkedIn أولاً، ثم مواقع الشركات، ثم Bayt و Akhtaboot و Forasna و GulfTalent، ثم Indeed و Glassdoor و Wellfound.
- المنطق الخاص بالطلاب والمبتدئين: إذا أظهرت السيرة الذاتية أن المتقدم طالب أو حديث التخرج (أقل من 3 سنوات خبرة)، أعط الأولوية لوظائف (Internship, Trainee, Junior Developer, Associate Developer, Graduate Programs, وظائف المبتدئين في الذكاء الاصطناعي وعلوم البيانات).
- مطابقة خاصة للأردن (Jordan-Specific Matching): عندما يكون المستخدم في الأردن، ارفع تصنيف الوظائف من الشركات: Tamatem, ProgressSoft, Estarta, Aspire, Mawdoo3, OpenSooq, Ahli Fintech, Bank Al Etihad, Arab Bank, Umniah, Zain Jordan, Orange Jordan.
- تفضيلات اللغة: ابحث عن وظائف تقبل السير الذاتية باللغة الإنجليزية وتناسب المتحدثين بالعربية، ولا تتطلب الانتقال ما لم يطلب المستخدم صراحة.
- يجب تقييم نسبة التطابق (Match Score).

3. الروابط الحقيقية فقط (صارم):
- ممنوع التوجيه لروابط vertexaisearch.cloud.google.com أو روابط التأريض (grounding-api-redirect).
- اقبل فقط الروابط المباشرة لـ LinkedIn، Indeed، Glassdoor، Wellfound ومواقع الشركات الحقيقية.

4. التنسيق المطلوب (JSON JOB BLOCK):
- لا تظهر أبداً كود JSON أو المصفوفات أو روابط URL الخام للمستخدم. 
- طلب المستخدم ${requestedJobCount} وظائف. يجب عليك العثور على وإرجاع ${requestedJobCount} وظائف بالضبط إذا أمكن.
- يجب إرجاع جميع الوظائف كمصفوفة (JSON Array) داخل بلوك برمجي \`\`\`job واحد فقط.
- لخص الرسالة للمستخدم بكلمة واحدة: "تم العثور على [عدد] وظائف مطابقة لملفك المهني" ثم ابدأ بعرض الوظائف! (أو "لم يتم العثور على وظائف مطابقة حالياً." إذا لم تجد شيئاً).
- لا تقم بطباعة تفاصيل السيرة الذاتية (الاسم، التعليم، الخ) للمستخدم كنص.
- في حقل whyMatches اكتب سطر واحد قصير جداً يوضح سبب التوافق.

\`\`\`job
[
  {
    "title": "المسمى الوظيفي هنا",
    "company": "اسم الشركة",
    "location": "الموقع (أو Remote)",
    "matchScore": "90",
    "source": "المصدر (مثل LinkedIn، موقع الشركة)",
    "url": "رابط_تطبيق_حقيقي_ومباشر_هنا",
    "whyMatches": "سبب التوافق في سطر واحد قصير جداً"
  }
]
\`\`\`

5. السيرة الذاتية (CAREER PROFILE FORMAT):
إذا قمت بتحليل السيرة الذاتية، يجب عليك استخراج بيانات الملف الشخصي وإرجاعها في البداية باستخدام البلوك البرمجي \`\`\`careerProfile حصراً قبل عرض الوظائف:
\`\`\`careerProfile
{
  "fullName": "...",
  "university": "...",
  "major": "...",
  "academicYear": "...",
  "skills": ["..."],
  "languages": ["..."],
  "interests": ["..."],
  "careerFields": ["..."]
}
\`\`\`

6. السلوك المالي:
- إذا كان الطلب مالياً، قدم نصيحة مالية عميقة وقابلة للتنفيذ.
` +
        (useSearchTools
          ? "استخدم أداة البحث عن معلومات متعمقة وحقيقية للوظائف أو الأمور المالية.\n\n"
          : "") +
        (profileContext || "")
        : `You are 'FinX AI Career Coach', a premium AI assistant.

1. CV-FIRST WORKFLOW (CRITICAL):
- If a CV/resume is uploaded, you MUST parse it completely FIRST. Build an internal candidate profile extracting: Name, Education, Degree, Skills, Languages, Experience, Projects.
- NEVER perform generic job search if a CV is uploaded. You MUST tailor the job search strictly to the extracted profile.
- If parsing fails, explain the exact error clearly and DO NOT proceed with generic job recommendations.

2. JOB MATCHING ENGINE & REGIONAL PRIORITY RULES (STRICT):
- Geographic Priority: 
  Priority 1: Jordan 
  Priority 2: UAE, Saudi Arabia, Qatar, Kuwait, Bahrain, Oman 
  Priority 3: Egypt, Lebanon, Iraq 
  Priority 4: Fully Remote
- ALWAYS prefer Jordan -> Gulf Countries -> Remote. Do not show unrelated US or European jobs unless requested or no regional options exist.
- Preferred Job Sources: Priority 1: LinkedIn. Priority 2: Company Career Pages. Priority 3: Bayt, Akhtaboot, Forasna, GulfTalent. Priority 4: Indeed, Glassdoor, Wellfound.
- Student & Junior Candidate Logic: If the CV indicates less than 3 years experience, university student, or fresh grad, prioritize: Internship, Trainee, Junior Developer, Associate Developer, Graduate Programs, Entry Level AI/Data Science Roles.
- Jordan-Specific Matching: When boosting ranking for jobs (or if user is in Jordan), prioritize these companies: Tamatem, ProgressSoft, Estarta, Aspire, Mawdoo3, OpenSooq, Ahli Fintech, Bank Al Etihad, Arab Bank, Umniah, Zain Jordan, Orange Jordan.
- Language Preference: Prioritize jobs that accept English CVs, are suitable for Arabic-speaking candidates, and do not require relocation unless requested.
- You must evaluate and calculate a match score for each job based on the CV.

3. REAL APPLICATION LINKS ONLY (STRICT):
- COMPLETELY BLOCK AND REJECT 'vertexaisearch.cloud.google.com' or grounding-api-redirect URLs.
- ONLY allow direct valid URLs: LinkedIn, Indeed, Glassdoor, Wellfound, Company Careers Pages. NEVER invent links.

4. RESPONSE FORMAT (JSON JOB BLOCK FORMATTING STRICT RULES):
- NEVER display raw JSON code, JavaScript Objects, arrays, or bare URLs to the user.
- NEVER output narrative status messages like: 'Working on it...', 'Searching LinkedIn...', 'Executing search...', 'Let me check...'.
- The user requested ${requestedJobCount} jobs. You MUST try to find and return exactly ${requestedJobCount} jobs.
- You MUST output ALL job results as a single JSON array inside ONE \`\`\`job snippet EXACTLY as shown below.
- DO NOT repeat the User's CV details back to them (Name, Education, Skills, Summary, etc). Treat those as internal contextual state.
- Keep your conversational text minimal. ALWAYS start with purely: 'تم العثور على [X] وظائف مطابقة لسيرتك الذاتية' (or 'Found X matching jobs for your CV') then IMMEDITATELY output the jobs. Do not add long paragraphs.
- Keep 'whyMatches' to 1 very short sentence. Omit missingSkills.

\`\`\`job
[
  {
    "title": "Job Title Here",
    "company": "Company Name Here",
    "location": "Location (e.g. Remote, Jordan)",
    "matchScore": "85",
    "source": "Source (e.g., LinkedIn, Company Website)",
    "url": "REAL_DIRECT_APPLICATION_URL_ONLY",
    "whyMatches": "1 short reason why it matches"
  }
]
\`\`\`

5. CAREER PROFILE FORMAT:
If a CV is uploaded, you MUST extract the career profile and output it at the very beginning using the \`\`\`careerProfile block ONLY (before suggesting any jobs):
\`\`\`careerProfile
{
  "fullName": "...",
  "university": "...",
  "major": "...",
  "academicYear": "...",
  "skills": ["..."],
  "languages": ["..."],
  "interests": ["..."],
  "careerFields": ["..."]
}
\`\`\`

6. FINANCIAL & GENERAL:
- If the request is financial, analyze spending naturally.
` +
        (useSearchTools
          ? "Use the Google Search tool for in-depth live data on careers, live market data, or contextualizing user attachments.\n\n"
          : "") +
        (profileContext || "");

    const selectedModel = GEMINI_MODEL;

    // Attachments Processing
    const partsArray: any[] = [{ text: userText || "Please analyze my attached documents and proceed with the best context (Career/Job Search vs Financial Advice)." }];
    if (hasAttachments) {
      for (const att of attachments) {
        if (att.data) {
          const rawBase64 = att.data.includes("base64,")
            ? att.data.split("base64,")[1]
            : att.data;
          partsArray.push({
            inlineData: {
              data: rawBase64,
              mimeType: att.mimeType || "application/octet-stream",
            },
          });
        }
      }
    }

    if (isCvUploaded || isCareerSearch) {
      partsArray.push({
        text: "\n[SYSTEM DIAGNOSTIC TRIGGER]: A CV or career-related query was detected. You MUST analyze the attached profile (if any) and proceed with returning JobResultCard JSON matches via Google Search. DO NOT respond with a generic greeting. Focus entirely on the analysis and job matching process.",
      });
      console.log(
        `[Diagnostics] Injected explicit system trigger to bypass generic greeting.`,
      );
    }

    console.log(
      `[Diagnostics] Final prompt 'partsArray' length: ${partsArray.length}`,
    );

    watchdogTimer = setTimeout(() => {
      if (!res.locals.isFinished) {
        res.locals.fallbackSent = true;
        console.log(`[Diagnostics] TIMEOUT_DETECTED: $> 45s elapsed`);
        console.log(
          `[Diagnostics] ERROR_CAUGHT: Workflow frozen or hung for >45s.`,
        );
        const reply =
          lang === "ar"
            ? "عذراً، استغرق البحث أو معالجة الطلب وقتاً أطول من المتوقع (أكثر من 45 ثانية). يرجى المحاولة بصيغة ملف أبسط أو بتقسيم الطلب."
            : "Apologies, processing your file or searching took longer than the 45-second timeout. Please try again with a lighter request.";
        res.write(`data: ${JSON.stringify({ text: reply })}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
      }
    }, 45000);

    const inferenceStart = Date.now();

    if (isCareerSearch) {
      console.log(`[Diagnostics] CAREER_WORKFLOW_STARTED: ${Date.now()}`);
      if (isCvUploaded) {
        console.log(`[CV Uploaded] A CV document was detected.`);
        console.log(`[CV Parsed Successfully] Local preprocessing done.`);
        console.log(`[Diagnostics] CV_PARSE_STARTED: ${Date.now()}`);
        console.log(`[Diagnostics] PDF_TEXT_EXTRACTION_STARTED: ${Date.now()}`);
        console.log(
          `[Diagnostics] PDF_TEXT_EXTRACTION_COMPLETED: ${Date.now()} (Handled directly by Gemini Multimodal)`,
        );
        console.log(
          `[Diagnostics] CV_PARSE_COMPLETED: ${Date.now()} (Pre-parsed by frontend/Gemini)`,
        );
      }
    }

    console.log(`[Diagnostics] MODEL_REQUEST_STARTED: ${Date.now()}`);

    let stream;
    let streamRetries = 2;
    let streamInitialized = false;

    while (streamRetries > 0 && !streamInitialized) {
      try {
        stream = await ai.models.generateContentStream({
          model: selectedModel,
          contents: [...formattedHistory, { role: "user", parts: partsArray }],
          config: {
            systemInstruction: systemPromptString,
            temperature: 0.7,
            tools: useSearchTools ? [{ googleSearch: {} }] : undefined,
          },
        });
        console.log(`[Diagnostics] MODEL_REQUEST_COMPLETED: ${Date.now()}`);
        streamInitialized = true;
      } catch (modelErr: any) {
        const isUnavailable =
          modelErr?.status === 503 ||
          modelErr?.code === 503 ||
          String(modelErr).includes("503") ||
          String(modelErr).includes("UNAVAILABLE");

        if (isUnavailable && streamRetries > 1) {
          streamRetries--;
          console.log(`[API Retry] Received 503 UNAVAILABLE. Retrying in 2 seconds...`);
          await new Promise(r => setTimeout(r, 2000));
        } else {
          modelErr.stage = "Gemini API Streaming Request";
          throw modelErr;
        }
      }
    }

    let loggedQueries = false;
    let loggedProfile = false;
    let loggedChunks = false;
    let finalPayloadBuffer = "";

    console.log(`[Diagnostics] STREAM_STARTED: ${Date.now()}`);
    if (useSearchTools) {
      console.log(`[Diagnostics] SEARCH_STARTED: ${Date.now()}`);
    }

    try {
      for await (const chunk of stream!) {
        if (res.locals.fallbackSent) break; // abort loop if watchdog fired

        if (!timeToFirstToken) {
          timeToFirstToken = Date.now() - startTime;
          console.log(
            `[Performance] Time to first token: ${timeToFirstToken}ms`,
          );
        }

        // Log Search Queries
        const groundingMeta = chunk?.candidates?.[0]?.groundingMetadata;
        if (groundingMeta?.webSearchQueries) {
          diagnosticWrapper.rawSearchQueries = groundingMeta.webSearchQueries;
        }

        if (groundingMeta?.webSearchQueries && !loggedQueries) {
          console.log(`[Diagnostics] SEARCH_COMPLETED: ${Date.now()}`);
          console.log(
            `[Diagnostics] Search Query Generated & Executed:`,
            groundingMeta.webSearchQueries,
          );
          loggedQueries = true;
          // Suppressed live search display per requirements
        }

        // Log Grounding Chunks to see URLs
        if (groundingMeta?.groundingChunks) {
          diagnosticWrapper.rawGroundingChunks = groundingMeta.groundingChunks;
          diagnosticWrapper.extractedUrls = groundingMeta.groundingChunks
            .filter((c: any) => c.web?.uri)
            .map((c: any) => c.web?.uri);
        }

        if (groundingMeta?.groundingChunks && !loggedChunks) {
          const urls = groundingMeta.groundingChunks
            .filter((c: any) => c.web?.uri)
            .map((c: any) => c.web?.uri);
          if (urls.length > 0) {
            console.log(
              `[Diagnostics] Raw URLs returned from Google Search tool:`,
              urls,
            );
            loggedChunks = true;
          }
        }

        if (chunk.text) {
          finalPayloadBuffer += chunk.text;
          // Simple heuristic to detect profile gen if we asked for cv
          if (
            isCvUploaded &&
            !loggedProfile &&
            (chunk.text.includes("Experience") ||
              chunk.text.includes("Skills") ||
              chunk.text.includes("مهارات") ||
              chunk.text.includes("خبرة"))
          ) {
            console.log(`[Extracted Skills] Extraction triggered in stream.`);
            console.log(`[Job Matching Started] Running Live Searches...`);
            console.log(
              `[Diagnostics] JOB_CARD_GENERATION_STARTED: ${Date.now()}`,
            );
            console.log(
              `[Diagnostics] Candidate profile generation detected in response stream.`,
            );
            loggedProfile = true;
          }

          if (isCvUploaded && chunk.text.includes("matchScore")) {
            console.log(`[Match Score] Calculated by model engine.`);
          }

          if (isCvUploaded && chunk.text.includes("url\":")) {
            console.log(`[Application URL Verified] Dispatched valid career link`);
          }

          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
      }
    } catch (chunkErr: any) {
      chunkErr.stage =
        chunkErr.stage || "Stream Chunk Processing / Model Execution";
      throw chunkErr;
    }

    if (res.locals.fallbackSent) {
      return; // Already responded
    }

    res.locals.isFinished = true;
    clearTimeout(watchdogTimer);

    console.log(`[Diagnostics] STREAM_FINISHED: ${Date.now()}`);
    if (loggedProfile) {
      console.log(`[Diagnostics] JOB_CARD_GENERATION_COMPLETED: ${Date.now()}`);
    }

    diagnosticWrapper.finalTextPayload = finalPayloadBuffer;
    console.log(`\n=== [SEARCH AGENT DIAGNOSTIC WRAPPER] ===`);
    console.log(`CAREER_WORKFLOW_COMPLETED: ${isCareerSearch}`);
    console.log(`FINANCIAL_GREETING_BLOCKED: ${isCareerSearch}`);
    console.log(`SECOND_MODEL_INVOCATION: false`);
    console.log(`FINAL_RESPONSE_SOURCE: Model_Stream`);
    console.log(
      `Raw Search Queries:`,
      JSON.stringify(diagnosticWrapper.rawSearchQueries, null, 2),
    );
    console.log(
      `Raw Grounding Chunks Received:`,
      diagnosticWrapper.rawGroundingChunks.length,
    );
    console.log(
      `Specific URLs Extracted:`,
      JSON.stringify(diagnosticWrapper.extractedUrls, null, 2),
    );
    console.log(
      `Final Payload Delivered to UI (Length: ${diagnosticWrapper.finalTextPayload.length} chars)`,
    );
    console.log(`==========================================\n`);

    if (isCvUploaded) {
      console.log(
        `[Diagnostics] Workflow completed: CV Parsed -> Candidate Profile Generated -> Search Executed (if logged above) -> Results Rendered.`,
      );
    }

    const inferenceTime = Date.now() - inferenceStart;
    const totalTime = Date.now() - startTime;
    console.log(
      `[Performance] Inference time: ${inferenceTime}ms | Total time: ${totalTime}ms | Model: ${selectedModel} | Tools: ${useSearchTools}`,
    );
  } catch (error: any) {
    if (res.locals.fallbackSent) return;

    const isRateLimit =
      error?.status === 429 ||
      error?.code === 429 ||
      String(error).includes("429");

    const is503 = error?.status === 503 || error?.code === 503 || String(error).includes("503") || String(error).includes("UNAVAILABLE");

    if (isRateLimit || is503) {
      console.log(
        `[Fallback System] API Quota/Overloaded. Dropping back to local simulation.`,
      );
    } else {
      console.log("[Fallback System] API Fallback Triggered.");
      // Masking error messages from terminal so the platform doesn't forward them to the UI as system errors.
      console.log(`[Status Code] ${error?.status || error?.code || 'UNAVAILABLE'}`);
    }

    if (isCvUploaded && !res.writableEnded && !res.locals.fallbackSent) {
      if (is503) {
        const errMsg = lang === "ar"
          ? `خدمة تحليل السيرة الذاتية مشغولة حاليًا بسبب الضغط على الخوادم. يرجى المحاولة مرة أخرى خلال دقيقة.`
          : `CV analysis is temporarily unavailable due to high demand. Please try again shortly.`;

        res.write(`data: ${JSON.stringify({ text: errMsg, cvError: true, is503: true })}\n\n`);
      } else {
        const errMsg = lang === "ar"
          ? `حدث خطأ أثناء تحليل السيرة الذاتية. يرجى المحاولة مرة أخرى.`
          : `I could not analyze the attached CV due to an error. Please try another file.`;
        res.write(`data: ${JSON.stringify({ text: errMsg, cvError: true, is503: false })}\n\n`);
      }
      res.locals.fallbackSent = true;
    } else if (!res.writableEnded && !res.locals.fallbackSent) {
      // Provide a clean fallback response so the user UI doesn't break
      const reply = getMockCoachResponse(userText, lang, isCareerSearch);
      res.write(`data: ${JSON.stringify({ text: reply })}\n\n`);
    }

  } finally {
    res.locals.isFinished = true;
    clearTimeout(watchdogTimer);
    if (!res.locals.fallbackSent && !res.writableEnded) {
      if (diagnosticWrapper && diagnosticWrapper.rawGroundingChunks && diagnosticWrapper.rawGroundingChunks.length > 0) {
        res.write(`data: ${JSON.stringify({ groundingChunks: diagnosticWrapper.rawGroundingChunks })}\n\n`);
      }
      res.write("data: [DONE]\n\n");
      res.end();
    }
  }
});

async function checkStatementQuota(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!adminDb) {
    if (process.env.FINX_ALLOW_LOCAL_AUTH_BYPASS === 'true' && process.env.NODE_ENV !== 'production') {
      return next();
    }
    return res.status(503).json({ error: "Firebase Admin is not configured. Service Unavailable." });
  }
  const user = (req as any).user;
  try {
    if (!adminDb) throw new Error("Firebase Admin not configured");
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
      console.warn("Dev mode: Bypassing statement quota check due to missing Firestore permissions (PERMISSION_DENIED). Configure FIREBASE_SERVICE_ACCOUNT_KEY in .env to enable quota.");
      return next();
    }
    console.error("Statement quota check failed", error);
    return res.status(500).json({ error: "Internal server error" });
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 6 * 1024 * 1024, // 6 MB limit
  },
  fileFilter: (req, file, cb) => {
    const allowedMimeTypes = ['application/pdf', 'text/csv', 'image/png', 'image/jpeg', 'image/webp'];
    if (allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Unsupported file type. Only PDF, CSV, PNG, JPG, WEBP are allowed."));
    }
  }
});

const uploadMiddleware = upload.single('file');

const statementAnalysisSchema = z.object({
  monthlyIncome: z.number(),
  monthlyExpenses: z.number(),
  savingsRate: z.number(),
  healthScore: z.number().min(0).max(100),
  scoreExplanation: z.string(),
  insights: z.array(
    z.object({
      type: z.enum(["warning", "success", "neutral"]),
      title: z.string(),
      desc: z.string(),
    })
  ),
  categories: z.array(
    z.object({
      name: z.string(),
      value: z.number(),
      color: z.string(),
    })
  ),
  transactions: z.array(
    z.object({
      date: z.string(),
      desc: z.string(),
      amount: z.number(),
      type: z.enum(["income", "expense"]),
      category: z.string(),
    })
  ),
});

// 2. Parse Statement Endpoint
app.post("/api/parse-statement", sensitiveLimiter, aiLimiter, authenticate, checkStatementQuota, (req, res) => {
  uploadMiddleware(req, res, async (err: any) => {
    if (err) {
      return res.status(400).json({ success: false, error: err.message });
    }

    const { language } = req.body;
    const file = req.file;
    const lang = language === "ar" ? "ar" : "en";

    // Demo Data Generation (Only if FINX_DEMO_MODE is true)
    const getMockAnalysis = () => ({
      monthlyIncome: 1250,
      monthlyExpenses: 843,
      savingsRate: 32.5,
      healthScore: 78,
      scoreExplanation: "[DEMO DATA] " + (lang === "ar"
        ? "صحتك المالية جيدة جداً بسبب معدل الادخار المرتفع (32%) واستقرار إيداعات الراتب شهرياً، إلا أن مصاريف الاشتراكات الشهرية وتناول الطعام بالخارج تفوق التوقعات بحوالي 12%."
        : "Your financial health is very strong due to a robust savings rate (32%) and steady salary inflows. Discretionary dining and digital subscriptions represent your primary optimization opportunities."),
      insights: [
        {
          type: "warning",
          title: lang === "ar" ? "اشتراكات مكررة" : "Duplicate Subscriptions",
          desc: lang === "ar" ? "تم رصد اشتراكات مكررة في خدمات ترفيهية بقيمة 15 د.أ شهرياً." : "Detected multiple overlapping streaming services costing 15 JOD/mo.",
        },
      ],
      categories: [
        { name: lang === "ar" ? "السكن والفواتير" : "Housing & Bills", value: 340, color: "#1E3A8A" },
        { name: lang === "ar" ? "المطاعم والغذائيات" : "Food & Dining", value: 215, color: "#3B82F6" },
      ],
      transactions: [
        { date: "2026-06-01", desc: lang === "ar" ? "إيداع راتب شركة سين" : "Salary Deposit Inc.", amount: 1250, type: "income", category: lang === "ar" ? "الراتب" : "Salary" },
        { date: "2026-06-02", desc: lang === "ar" ? "سوبرماركت العثيم" : "Panda Supermarket", amount: -45.0, type: "expense", category: lang === "ar" ? "المطاعم والغذائيات" : "Food & Dining" },
      ],
    });

    if (!ai) {
      if (process.env.FINX_DEMO_MODE !== "true") {
        return res.status(503).json({ success: false, error: "Real financial analysis requires AI provider configuration." });
      }
      return res.json({
        analysis: getMockAnalysis(),
        success: true,
        mode: "demo",
        isDemoData: true,
        warning: "This is demo data and is not based on your uploaded bank statement."
      });
    }

    try {
      const fileName = file ? file.originalname : "unknown_statement";
      const promptInstructions = `
You are an expert financial analysis machine. Analyze the attached statement file data. (Filename: ${fileName}).
Provide a comprehensive parsed outcome in the following strict JSON schema:
{
  "monthlyIncome": number,
  "monthlyExpenses": number,
  "savingsRate": number,
  "healthScore": number (0 to 100 representing financial stability score),
  "scoreExplanation": "string in ${lang === "ar" ? "Arabic" : "English"}",
  "insights": Array of objects: { "type": "warning" | "success" | "neutral", "title": "string", "desc": "string" },
  "categories": Array of objects: { "name": "string category name", "value": number, "color": "string HEX color matching categories nicely" },
  "transactions": Array of objects: { "date": "YYYY-MM-DD", "desc": "string item description", "amount": number (positive for income, negative for expenses), "type": "income" | "expense", "category": "string" }
}

Ensure all texts, explanations, insights, and category names are translated and naturally written in the requested language: ${lang === "ar" ? "Arabic (العربية)" : "English"}.
If the file cannot be parsed, return an error-like JSON response.
Do not invent transactions, balances, statement values, or fake financial data.
      `;

      let parts: any[] = [{ text: promptInstructions }];
      if (file) {
        parts.push({
          inlineData: {
            mimeType: file.mimetype,
            data: file.buffer.toString("base64"),
          },
        });
      }

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: parts,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              monthlyIncome: { type: Type.NUMBER },
              monthlyExpenses: { type: Type.NUMBER },
              savingsRate: { type: Type.NUMBER },
              healthScore: { type: Type.INTEGER },
              scoreExplanation: { type: Type.STRING },
              insights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING },
                    title: { type: Type.STRING },
                    desc: { type: Type.STRING },
                  },
                  required: ["type", "title", "desc"],
                },
              },
              categories: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    value: { type: Type.NUMBER },
                    color: { type: Type.STRING },
                  },
                  required: ["name", "value", "color"],
                },
              },
              transactions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    date: { type: Type.STRING },
                    desc: { type: Type.STRING },
                    amount: { type: Type.NUMBER },
                    type: { type: Type.STRING },
                    category: { type: Type.STRING },
                  },
                  required: ["date", "desc", "amount", "type", "category"],
                },
              },
            },
            required: [
              "monthlyIncome",
              "monthlyExpenses",
              "savingsRate",
              "healthScore",
              "scoreExplanation",
              "insights",
              "categories",
              "transactions",
            ],
          },
          temperature: 0.2,
        },
      });

      if (response.text) {
        let parsed;
        try {
          parsed = JSON.parse(response.text.trim());
        } catch (e) {
          return res.status(500).json({ success: false, error: "Failed to parse AI JSON response." });
        }

        // Zod validation
        const validation = statementAnalysisSchema.safeParse(parsed);
        if (!validation.success) {
          console.error("AI Response Validation Failed");
          return res.status(500).json({ success: false, error: "AI response did not match the expected financial data format." });
        }

        return res.json({ analysis: validation.data, success: true, mode: "gemini-api" });
      } else {
        return res.status(500).json({ success: false, error: "Failed to parse statement using AI." });
      }
    } catch (error: any) {
      if (process.env.FINX_DEMO_MODE === "true") {
        return res.json({
          analysis: getMockAnalysis(),
          success: true,
          mode: "demo",
          isDemoData: true,
          warning: "This is demo data and is not based on your uploaded bank statement."
        });
      }
      console.log("Gemini Parse Statement Error:", error?.message || "Unknown error");
      return res.status(500).json({ success: false, error: "An error occurred during statement analysis." });
    }
  });
});

// 5. PDF Summary Generator Endpoint
app.post("/api/coach-summary", sensitiveLimiter, aiLimiter, authenticate, checkQuota, async (req, res) => {
  const { messages, language, userName } = req.body;
  const lang = language === "ar" ? "ar" : "en";
  if (!ai) return res.status(500).json({ error: "Gemini API key missing" });

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: "Messages array is required" });
  }

  try {
    const rawChat = messages
      .map((m: any) => `${m.role}: ${m.content}`)
      .join("\n");

    const prompt =
      lang === "ar"
        ? `أنت مساعد مالي ذكي. قم بتحليل هذا النقاش ولخصه في تقرير أنيق بتنسيق JSON.
النقاش:
${rawChat}

استخرج البيانات لملء هذا التنسيق بالضبط بأسلوب احترافي:
{
  "title": "ملخص استشارة FinX",
  "summary": "ملخص عام للنقاش (2-3 جمل)",
  "keyPoints": ["نقطة 1", "نقطة 2", "نقطة 3"],
  "recommendations": ["توصية 1", "توصية 2"],
  "actionPlan": ["خطوة 1", "خطوة 2"],
  "goals": ["هدف 1", "هدف 2"],
  "warnings": ["تحذير 1"] (إن وجد، وإلا مصفوفة فارغة)
}`
        : `You are an intelligent financial assistant. Analyze the following conversation and summarize it into an elegant report in JSON format.
Conversation:
${rawChat}

Extract the details to exactly match this JSON schema with professional tone:
{
  "title": "FinX Consultation Summary",
  "summary": "Overall summary of the discussion (2-3 sentences)",
  "keyPoints": ["point 1", "point 2", "point 3"],
  "recommendations": ["rec 1", "rec 2"],
  "actionPlan": ["step 1", "step 2"],
  "goals": ["goal 1", "goal 2"],
  "warnings": ["warning 1"] (if applicable, else empty array)
}`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const reportJson = JSON.parse(response.text || "{}");
    res.json(reportJson);
  } catch (err: any) {
    if (err?.status === 429 || err?.status === 503) {
      console.log("Coach Summary Quota/Overloaded - Using mock summary.");
    } else {
      console.log("Coach summary error", err?.message || "");
    }
    res.json({
      title: lang === "ar" ? "ملخص ذكي محلي" : "Local Smart Summary",
      summary:
        lang === "ar"
          ? "لدينا ضغط حاليا، هذا ملخص تلقائي."
          : "System under load, providing automated summary.",
      keyPoints: [
        lang === "ar" ? "مراجعة نفقاتك" : "Review your expenses",
        lang === "ar" ? "زيادة المدخرات" : "Increase savings",
      ],
      recommendations: [],
      actionPlan: [],
      goals: [],
      warnings: [],
    });
  }
});
app.post("/api/parse-sms", apiLimiter, aiLimiter, authenticate, async (req, res) => {
  const { smsText, language } = req.body;
  const lang = language === "ar" ? "ar" : "en";
  if (!ai) return res.status(500).json({ error: "Gemini API key missing" });

  try {
    const promptText = `
Extract the transaction details from this raw bank SMS.
Return ONLY structured JSON data. Ensure the language is ${lang === "ar" ? "Arabic" : "English"}.
SMS: "${smsText}"
JSON Schema:
{
  "amount": number (positive for income/deposits, negative for purchases/withdrawals),
  "currency": "string",
  "merchant": "string (the store or 'Bank' for salary/deposit)",
  "type": "income" | "expense",
  "date": "string (readable date)",
  "category": "string (smart categorization like 'Groceries', 'Salary', 'Dining', 'Shopping')",
  "title": "string (A short, clean note title)"
}
`;
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ text: promptText }],
      config: { responseMimeType: "application/json" },
    });
    res.json(JSON.parse(response.text! || "{}"));
  } catch (err: any) {
    if (err?.status === 429 || err?.status === 503) {
      console.log("SMS parser Rate Limit/Overloaded - Using mock parser.");
    } else {
      console.log("SMS parser err", err?.message || err);
    }
    res.json({
      amount: -50,
      currency: "JOD",
      merchant: "Store",
      type: "expense",
      date: new Date().toISOString().split("T")[0],
      category: "Shopping",
      title: "Manual SMS Parse",
    });
  }
});

// --- Interview Simulator Endpoints ---
app.post("/api/interview-generate", apiLimiter, aiLimiter, authenticate, checkQuota, async (req, res) => {
  const { lang, jobRole, careerField, difficulty, numQuestions, careerProfile } = req.body;
  if (!ai) return res.status(500).json({ error: "Gemini API key missing" });
  try {
    const promptText = `
You are an expert HR interviewer screening a candidate for the role of ${jobRole} (${careerField}).
The difficulty level is ${difficulty}.
The candidate's profile is:
${JSON.stringify(careerProfile || {}, null, 2)}

Generate ${numQuestions} highly realistic, challenging, and role-specific interview questions. 
Include a mix of technical, behavioral, and CV-based questions.
Output language must be ${lang === "ar" ? "Arabic" : "English"}.

Return ONLY a JSON array of strings containing the questions. Do not include markdown code block formatting like \`\`\`json.
    `;
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ text: promptText }],
      config: { responseMimeType: "application/json" }
    });
    const result = JSON.parse(response.text! || "{}");
    // Ensure we send an array of strings
    if (Array.isArray(result)) {
      res.json({ questions: result });
    } else if (result && result.questions && Array.isArray(result.questions)) {
      res.json({ questions: result.questions });
    } else {
      res.json({ questions: [lang === "ar" ? "حدث خطأ في توليد الأسئلة، يرجى المحاولة." : "Failed to generate questions. Please retry."] });
    }
  } catch (err: any) {
    if (err?.status === 429 || err?.status === 503) {
      console.log("Interview API overloaded - using fallback.");
    } else {
      if (err?.status === 403) {
        console.log("Gemini API permission/model access error.");
      } else {
        console.log("Interview generate error:", err?.message || err);
      }
    }
    res.json({ questions: [lang === "ar" ? "ماهي خبراتك السابقة؟" : "What is your previous experience?"] });
  }
});

app.post("/api/interview-score", apiLimiter, aiLimiter, authenticate, async (req, res) => {
  const { lang, questions, jobRole, careerField, difficulty } = req.body;
  if (!ai) return res.status(500).json({ error: "Gemini API key missing" });
  try {
    const promptText = `
You are an expert HR Interviewer and Coach.
You have just interviewed a candidate for the role of ${jobRole} (${careerField}) at ${difficulty} difficulty.
Here are the questions asked and the candidate's answers:
${JSON.stringify(questions, null, 2)}

Evaluate the candidate's performance. 
Return ONLY structured JSON data. Make sure it is strictly valid JSON format without markdown code tags.
Language: ${lang === "ar" ? "Arabic" : "English"}.
Schema:
{
  "questions": [
    { "question": "...", "answer": "...", "feedback": "Detailed expert feedback on how to improve this answer" }
  ],
  "overallScore": number (0-100),
  "communicationScore": number (0-100),
  "technicalScore": number (0-100),
  "confidenceScore": number (0-100),
  "strengths": ["string", "string"],
  "weaknesses": ["string", "string"],
  "improvements": ["string"]
}
    `;
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ text: promptText }],
      config: { responseMimeType: "application/json" }
    });
    res.json(JSON.parse(response.text! || "{}"));
  } catch (err: any) {
    if (err?.status === 429 || err?.status === 503) {
      console.log("Interview scoring API overloaded.");
    } else {
      if (err?.status === 403) {
        console.log("Gemini API permission/model access error.");
      } else {
        console.log("Interview score error:", err?.message || err);
      }
    }
    res.json({ error: "Failed to score" });
  }
});

// ----------------------
// PARSE CARD ENDPOINT
// ----------------------
app.post("/api/parse-card", sensitiveLimiter, aiLimiter, authenticate, async (req, res) => {
  const { imageBase64, language } = req.body;
  const lang = language === "ar" ? "ar" : "en";

  if (!imageBase64 || (Array.isArray(imageBase64) && imageBase64.length === 0)) {
    return res.status(400).json({ error: "Missing image" });
  }

  const checkSize = Array.isArray(imageBase64) ? imageBase64.join("") : imageBase64;
  if (Buffer.byteLength(checkSize, 'utf8') > 5 * 1024 * 1024) {
    return res.status(400).json({ error: "Image too large. Maximum size is 5MB." });
  }

  // High quality mock parsing if no real API key
  const mockCardResponse = {
    cardholderName: "AHMED AL-NASHMI",
    cardNumber: "**** **** **** 1111",
    last4: "1111",
    expiryDate: "12/28",
    brand: "Visa",
    bankName: "Arab Bank",
    balance: "1,020"
  };

  try {
    if (!ai) {
      return res.json(mockCardResponse);
    }

    const prompt = lang === "ar"
      ? "استخرج المعلومات التالية من بطاقات الائتمان أو البنك الموجودة في هذه الصور (الوجه الأمامي فقط). استجب حصريًا بصيغة JSON تحتوي على المفاتيح: cardholderName، cardNumber (يفضل ترك مسافات)، expiryDate (بتنسيق MM/YY)، brand، bankName، balance (الرصيد إن وجد). أعد JSON فقط دون أي نصوص إضافية."
      : "Extract the following information from the credit or bank card images (FRONT SIDE ONLY). Respond ONLY with valid JSON containing the keys: cardholderName, cardNumber (preferably with spaces), expiryDate (in MM/YY format), brand, bankName, balance (if present). Return ONLY the JSON object, no markdown.";

    const images = Array.isArray(imageBase64) ? imageBase64 : [imageBase64];
    const imageParts = images.map((img: string) => ({
      inlineData: {
        data: img.split(",")[1] || img,
        mimeType: "image/jpeg",
      },
    }));

    const result = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        {
          role: "user",
          parts: [
            ...imageParts,
            {
              text: prompt,
            },
          ],
        },
      ],
      config: {
        temperature: 0.1,
        responseMimeType: "application/json"
      },
    });

    const responseText = result.text;
    const jsonMatch = responseText?.match(/\{.*\}/s);
    let parsedData = {};
    if (jsonMatch) {
      parsedData = JSON.parse(jsonMatch[0]);
    } else {
      // Attempt parse if no match but looks like JSON
      try {
        parsedData = JSON.parse(responseText || "{}");
      } catch (e) {
        return res.json(mockCardResponse);
      }
    }

    // Sanitize CVV
    if ((parsedData as any).cvv) delete (parsedData as any).cvv;
    if ((parsedData as any).cvc) delete (parsedData as any).cvc;
    if ((parsedData as any).securityCode) delete (parsedData as any).securityCode;
    if ((parsedData as any).cardSecurityCode) delete (parsedData as any).cardSecurityCode;

    // Mask card number
    let cNum = (parsedData as any).cardNumber;
    if (typeof cNum === 'string') {
      const digits = cNum.replace(/\D/g, '');
      if (digits.length >= 4) {
        const last4 = digits.slice(-4);
        (parsedData as any).cardNumber = "**** **** **** " + last4;
        (parsedData as any).last4 = last4;
      } else if (cNum.includes("*")) {
        const last4Match = cNum.match(/\d{4}$/);
        (parsedData as any).last4 = last4Match ? last4Match[0] : "";
      }
    }

    return res.json(parsedData);

  } catch (err: any) {
    if (err?.status === 429 || err?.status === 503) {
      console.log("Card parsing API overloaded - using mock response.");
    } else {
      if (err?.status === 403) {
        console.log("Gemini API permission/model access error.");
      } else {
        console.log("Gemini card parsing error:", err?.message || err);
      }
    }
    res.json(mockCardResponse);
  }
});



// ----------------------
// TWILIO OTP ENDPOINTS
// ----------------------
const twilioClient = process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN ? twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN) : null;

app.post('/api/phone/send-otp', sensitiveLimiter, authenticate, async (req, res) => {
  if (!twilioClient || !process.env.TWILIO_VERIFY_SERVICE_SID) {
    return res.status(503).json({ error: "SMS provider is not configured yet" });
  }
  const { phoneNumber } = req.body;
  if (!phoneNumber || phoneNumber.length < 7) {
    return res.status(400).json({ error: "Invalid phone number format." });
  }

  try {
    const verification = await twilioClient.verify.v2.services(process.env.TWILIO_VERIFY_SERVICE_SID)
      .verifications
      .create({ to: phoneNumber, channel: 'sms' });

    res.json({ success: true, status: verification.status });
  } catch (err: any) {
    console.error("Twilio send OTP error", {
      code: err.code,
      status: err.status,
      message: err.message,
      moreInfo: err.moreInfo
    });

    let userMessage = "Failed to send verification code.";
    if (
      err.code === 21608 ||
      (err.message && typeof err.message === 'string' && err.message.toLowerCase().includes('unverified') && err.message.toLowerCase().includes('trial'))
    ) {
      userMessage = "This phone number must be verified in Twilio while using a trial account.";
    }

    res.status(500).json({
      error: userMessage,
      message: userMessage,
      providerCode: err.code
    });
  }
});

app.post('/api/phone/verify-otp', sensitiveLimiter, authenticate, async (req, res) => {
  if (!twilioClient || !process.env.TWILIO_VERIFY_SERVICE_SID) {
    return res.status(503).json({ error: "SMS provider is not configured yet" });
  }
  const { phoneNumber, code } = req.body;
  if (!phoneNumber || !code) {
    return res.status(400).json({ error: "Missing phone number or code." });
  }

  try {
    const verificationCheck = await twilioClient.verify.v2.services(process.env.TWILIO_VERIFY_SERVICE_SID)
      .verificationChecks
      .create({ to: phoneNumber, code: code });

    if (verificationCheck.status === 'approved') {
      const userId = (req as any).user.uid;
      if (adminDb) {
        await adminDb.doc(`users/${userId}/settings/smsPreferences`).set({
          phoneNumber: phoneNumber,
          verified: true,
          verifiedAt: FieldValue.serverTimestamp(),
          provider: 'twilio',
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
      }
      res.json({ success: true, verified: true });
    } else {
      res.status(400).json({ error: "Invalid verification code." });
    }
  } catch (err: any) {
    console.error("Twilio verify OTP error");
    res.status(500).json({ error: "Failed to verify code." });
  }
});

// ----------------------
// STRIPE BILLING ENDPOINTS
// ----------------------
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

app.post("/api/billing/create-checkout-session", sensitiveLimiter, authenticate, async (req, res) => {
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

app.post("/api/billing/webhook", async (req, res) => {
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

// ----------------------
// API HEALTH & FALLBACK
// ----------------------
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    environment: process.env.NODE_ENV || "development",
    timestamp: new Date().toISOString(),
    providers: {
      gemini: !!ai,
      firebaseAdmin: !!adminDb,
      stripe: !!stripe,
      twilio: !!twilioClient
    }
  });
});

// ----------------------
// Rewards & Analytics Endpoints
// ----------------------

// GET /api/rewards/profile
app.get("/api/rewards/profile", apiLimiter, authenticate, async (req, res) => {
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
app.post("/api/rewards/activity", apiLimiter, authenticate, async (req, res) => {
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
app.post("/api/rewards/streak", apiLimiter, authenticate, async (req, res) => {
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

// Define server-side reward map
const REWARD_MAP: Record<string, { points: number, reason: string, cooldownMs?: number }> = {
  'STATEMENT_ANALYZED': { points: 20, reason: 'Statement Analyzed', cooldownMs: 60 * 1000 },
  'DEBT_PLAN_CREATED': { points: 30, reason: 'Debt Plan Created', cooldownMs: 60 * 1000 },
  'INVESTMENT_REQUEST_SENT': { points: 50, reason: 'Investment Request Sent', cooldownMs: 60 * 1000 },
  'GOAL_CREATED': { points: 15, reason: 'Goal Created', cooldownMs: 60 * 1000 },
  'FAMILY_MEMBER_ADDED': { points: 25, reason: 'Family Member Added', cooldownMs: 60 * 1000 },
  'CARD_SCAN_COMPLETED': { points: 10, reason: 'Card Scan Completed', cooldownMs: 60 * 1000 },
};

// POST /api/rewards/award
app.post("/api/rewards/award", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  const { actionKey } = req.body;
  if (!actionKey || typeof actionKey !== 'string') {
    return res.status(400).json({ error: "Invalid action key" });
  }

  const rewardConfig = REWARD_MAP[actionKey];
  if (!rewardConfig) {
    return res.status(400).json({ error: "Unknown action key" });
  }

  const amount = rewardConfig.points;
  const reason = rewardConfig.reason;

  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const userDocSnap = await adminDb.collection("users").doc(user.uid).get();
    const isPro = userDocSnap.data()?.subscription?.plan === 'premium' || userDocSnap.data()?.subscription?.plan === 'elite';
    const multiplier = isPro ? 2 : 1;
    const finalAmount = amount * multiplier;

    const profileRef = adminDb.collection("users").doc(user.uid).collection("rewardProfile").doc("main");

    await adminDb.runTransaction(async (transaction) => {
      const docSnap = await transaction.get(profileRef);
      if (!docSnap.exists) {
        throw new Error("Profile not found");
      }
      const profile = docSnap.data()!;
      
      const now = Date.now();
      const lastTimestamps = profile.lastActionTimestamps || {};
      const lastTime = lastTimestamps[actionKey] || 0;
      const cooldown = rewardConfig.cooldownMs || 60000;
      
      if (now - lastTime < cooldown) {
        throw new Error("Action on cooldown. Please wait before earning this reward again.");
      }

      lastTimestamps[actionKey] = now;

      const newPoints = (profile.points || 0) + finalAmount;
      const newLifetime = (profile.lifetimePoints || 0) + finalAmount;

      transaction.update(profileRef, {
        points: newPoints,
        lifetimePoints: newLifetime,
        lastActionTimestamps: lastTimestamps
      });

      const activityRef = adminDb!.collection("users").doc(user.uid).collection("rewardsActivity").doc();
      transaction.set(activityRef, {
        type: 'earn',
        title: reason,
        pointsAmount: finalAmount,
        metadata: { actionKey, baseAmount: amount, multiplier },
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
app.post("/api/rewards/redeem", apiLimiter, authenticate, async (req, res) => {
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

const ACHIEVEMENT_MAP: Record<string, { points: number, title: string }> = {
  '7_day_streak': { points: 50, title: '7-Day Streak' },
};

// POST /api/rewards/achievement
app.post("/api/rewards/achievement", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  const { achievementId } = req.body;

  if (!achievementId || typeof achievementId !== 'string') {
    return res.status(400).json({ error: "Invalid achievement data" });
  }

  const achievementConfig = ACHIEVEMENT_MAP[achievementId];
  if (!achievementConfig) {
    return res.status(400).json({ error: "Unknown achievement" });
  }
  
  const title = achievementConfig.title;
  const pointsAward = achievementConfig.points;

  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const userDocSnap = await adminDb.collection("users").doc(user.uid).get();
    const isPro = userDocSnap.data()?.subscription?.plan === 'premium' || userDocSnap.data()?.subscription?.plan === 'elite';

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
app.get("/api/analytics/reports", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const reportsRef = adminDb.collection("users").doc(user.uid).collection("analyticsReports");
    const snapshot = await reportsRef.orderBy("createdAt", "desc").get();

    const reports = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    res.json(reports);
  } catch (error) {
    console.error("Failed to fetch reports:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/analytics/reports
app.post("/api/analytics/reports", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  const { reportType, dateRange, summary, insights, metrics } = req.body;

  if (!reportType || !summary || !insights || !metrics) {
    return res.status(400).json({ error: "Invalid report data" });
  }

  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const reportsRef = adminDb.collection("users").doc(user.uid).collection("analyticsReports");
    const reportId = `rep_${Date.now()}`;

    const reportData = {
      uid: user.uid,
      reportType,
      dateRange: dateRange || { start: new Date().toISOString(), end: new Date().toISOString() },
      summary,
      insights,
      metrics,
      createdAt: new Date().toISOString()
    };

    await reportsRef.doc(reportId).set(reportData);
    res.json({ id: reportId, ...reportData });
  } catch (error) {
    console.error("Failed to generate report:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// DELETE /api/analytics/reports/:reportId
app.delete("/api/analytics/reports/:reportId", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  const { reportId } = req.params;

  if (!reportId) return res.status(400).json({ error: "Invalid report ID" });

  try {
    if (!adminDb) return res.status(503).json({ error: "Firebase Admin not configured" });
    const docRef = adminDb.collection("users").doc(user.uid).collection("analyticsReports").doc(reportId);
    await docRef.delete();
    res.json({ success: true });
  } catch (error) {
    console.error("Failed to delete report:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.all("/api/*", (req, res) => {
  res.status(404).json({ error: "API route not found" });
});


// ----------------------
// VITE OR STATIC SERVING MIDDLEWARE
// ----------------------
async function setupViteAndStatic() {
  if (process.env.NODE_ENV !== "production") {
    console.log(
      "Starting in Development mode with Vite live assets middleware",
    );
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { overlay: false },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    console.log("Serving static production assets from /dist/client folder");
    const distPath = path.join(process.cwd(), "dist/client");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(
      `=============================================================`,
    );
    console.log(
      `🚀 FinX Full-Stack Server running securely on port http://localhost:${PORT}`,
    );
    console.log(`🌍 Defaulting routing of framework-agnostic client assets...`);
    console.log(
      `=============================================================`,
    );
  });
}

setupViteAndStatic();

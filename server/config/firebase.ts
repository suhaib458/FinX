import * as admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';

let adminApp: any;
let adminDb: FirebaseFirestore.Firestore | null = null;
let adminAuth: any | null = null;

try {
  let hasValidCredentials = false;
  let credential;

  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    credential = admin.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    });
    hasValidCredentials = true;
    console.log("Firebase Admin initialized via FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY");
  }
  else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    if (fs.existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS)) {
      hasValidCredentials = true;
      console.log("Firebase Admin initialized via GOOGLE_APPLICATION_CREDENTIALS");
    } else {
      console.error(`[FATAL] GOOGLE_APPLICATION_CREDENTIALS path does not exist: ${process.env.GOOGLE_APPLICATION_CREDENTIALS}`);
      process.exit(1);
    }
  }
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

export { adminApp, adminDb, adminAuth };

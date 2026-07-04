import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { apiLimiter } from "../middleware/security";
import { adminDb, adminAuth } from "../config/firebase";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from '@simplewebauthn/server';

const router = Router();

router.get("/generate-registration-options", apiLimiter, authenticate, async (req, res) => {
  const user = (req as any).user;
  try {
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

router.post("/verify-registration", apiLimiter, authenticate, async (req, res) => {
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
        createdAt: new Date().toISOString()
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

router.get("/generate-authentication-options", apiLimiter, async (req, res) => {
  try {
    const rpID = process.env.RP_ID || req.hostname;
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
    });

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

router.post("/verify-authentication", apiLimiter, async (req, res) => {
  const body = req.body;

  try {
    if (!body.response.userHandle) {
      return res.status(400).json({ error: "No userHandle returned by authenticator" });
    }

    const uid = Buffer.from(body.response.userHandle, 'base64url').toString('utf8');
    const credentialIdStr = body.id;

    if (!adminDb || !adminAuth) return res.status(503).json({ error: "Firebase Admin not configured" });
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

    if (verification.verified && verification.authenticationInfo) {
      const { authenticationInfo } = verification;
      await docRef.update({ counter: authenticationInfo.newCounter });
      await challengeDoc.ref.update({ consumed: true });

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

export default router;

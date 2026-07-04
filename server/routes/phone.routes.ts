import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { sensitiveLimiter } from "../middleware/security";
import { twilioClient } from "../services/twilio.service";
import { adminDb } from "../config/firebase";
import { FieldValue } from "firebase-admin/firestore";

const router = Router();

router.post('/send-otp', sensitiveLimiter, authenticate, async (req, res) => {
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

router.post('/verify-otp', sensitiveLimiter, authenticate, async (req, res) => {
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

export default router;

import { Request, Response, NextFunction } from "express";
import { adminDb, adminAuth } from "../config/firebase";

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  if (process.env.FINX_ALLOW_LOCAL_AUTH_BYPASS === 'true' && process.env.NODE_ENV !== 'production' && !adminDb) {
    (req as any).user = { uid: "local-dev-user", email: "local-dev@finx.dev" };
    return next();
  }

  if (!adminDb || !adminAuth) {
    return res.status(503).json({ error: "Firebase Admin is not configured. Service Unavailable." });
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

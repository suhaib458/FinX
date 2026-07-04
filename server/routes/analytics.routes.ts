import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { apiLimiter } from '../middleware/security';
import { adminDb } from '../config/firebase';
import { FieldValue } from 'firebase-admin/firestore';

const router = Router();

router.get("/reports", apiLimiter, authenticate, async (req, res) => {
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

router.post("/reports", apiLimiter, authenticate, async (req, res) => {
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

router.delete("/reports/:reportId", apiLimiter, authenticate, async (req, res) => {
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


export default router;

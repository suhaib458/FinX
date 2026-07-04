import express from 'express';
import { securityHeaders } from './middleware/security';

import coachRoutes from './routes/coach.routes';
import statementRoutes from './routes/statement.routes';
import smsRoutes from './routes/sms.routes';
import cardRoutes from './routes/card.routes';
import interviewRoutes from './routes/interview.routes';
import webauthnRoutes from './routes/webauthn.routes';
import billingRoutes from './routes/billing.routes';
import rewardsRoutes from './routes/rewards.routes';
import analyticsRoutes from './routes/analytics.routes';
import phoneRoutes from './routes/phone.routes';
import upgradeRoutes from './routes/upgrade.routes';

const app = express();

app.set("trust proxy", 1);
app.use(securityHeaders);
app.use(express.json({
  limit: "12mb",
  verify: (req, res, buf) => {
    if ((req as any).originalUrl.startsWith('/api/billing/webhook')) {
      (req as any).rawBody = buf.toString();
    }
  }
}));

// Core Feature Routes (mapped to /api)
app.use('/api', coachRoutes);         // /api/coach, /api/coach-stream, /api/coach-summary
app.use('/api', statementRoutes);     // /api/parse-statement
app.use('/api', smsRoutes);           // /api/parse-sms
app.use('/api', cardRoutes);          // /api/parse-card
app.use('/api', interviewRoutes);     // /api/interview-generate, /api/interview-score

// Domain Specific Routes (mapped to their domain)
app.use('/api/webauthn', webauthnRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api', upgradeRoutes); // handles /api/upgrade
app.use('/api/rewards', rewardsRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/phone', phoneRoutes);

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    version: "1.0.0",
    features: {
      auth: true,
      passkeys: true,
      aiCoach: true,
      documentParsing: true,
      mockModeActive: false
    }
  });
});

app.all("/api/*", (req, res) => {
  res.status(404).json({ error: "API route not found" });
});

export default app;

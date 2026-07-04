import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { isProd } from '../config/env';

export const sensitiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // Limit each IP to 20 requests per window for sensitive routes
  message: { error: "Too many requests to this endpoint, please try again later." },
  validate: false
});

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per window
  message: { error: "Too many requests, please try again later." },
  validate: false
});

export const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 50, // 50 requests per hour per IP
  message: { error: "AI rate limit exceeded, please try again later." },
  validate: false
});

export const securityHeaders = helmet({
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
});

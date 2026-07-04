# FinX Deployment Architecture

FinX is a React/Vite frontend with an Express backend located in `server.ts`.

## Architecture Overview
- **Frontend**: React application built with Vite.
- **Backend**: Express API in `server.ts` managing AI parsing, WebAuthn, upgrades, and Firebase Admin.
- **Database**: Firebase Firestore.

## Deployment Options

Firebase Hosting **alone** serves the frontend only. The `server.ts` Express API routes require a Node backend deployment.

### Recommended Backend Deployment Options:
1. **Google Cloud Run**: Recommended for containerized serverless deployment.
2. **Render**: Ideal for simple Node.js web services.
3. **Railway**: Quick setup for fullstack repositories.
4. **VPS**: Custom setup on Ubuntu/Debian using PM2 or Docker.

### Using Firebase Hosting with Cloud Run
If you are using Firebase Hosting for the frontend and Cloud Run for the backend, you must set up Firebase Hosting API rewrites in `firebase.json` so requests to `/api` are directed to the Cloud Run service.

*Note: Do not invent a fake Cloud Run service name in `firebase.json`. Replace `<YOUR_CLOUD_RUN_SERVICE_NAME>` with the actual provisioned service name.*

## Production Environment Setup Requirements

Before deploying to production, ensure the following environment variables are securely configured in your hosting provider's secrets manager (e.g., Google Secret Manager, Render Environment Variables).

### Required Production Variables:
- `NODE_ENV`: Must be set to `production` to enforce security measures and fail-fast validation.
- `PORT`: Usually injected by the hosting provider (e.g., 8080 on Cloud Run).
- `APP_ORIGIN` / `CLIENT_URL` / `APP_URL`: Must be set to your exact production domain (e.g., `https://yourdomain.com`). This ensures CORS and WebAuthn operate securely.
- `GEMINI_API_KEY`: Required for core AI features.
- `RP_ID`: The relying party ID for WebAuthn (e.g., `yourdomain.com`).
- `FIREBASE_SERVICE_ACCOUNT_KEY`: Required for Firebase Admin operations in backend, depending on your authentication strategy.

### Optional / Future Variables (For Phase 5 & 6):
- **Stripe**: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PREMIUM_PRICE_ID`, `STRIPE_ELITE_PRICE_ID`
- **Twilio**: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`
- **Redis**: `REDIS_URL`

**Security Notes:**
1. The backend will crash on startup if required variables (`GEMINI_API_KEY`, `PORT`, `APP_ORIGIN`) are missing in production.
2. Never commit your `.env` file to version control. Reference `.env.example` to understand the schema.

## Stripe Webhook Setup (Phase 2)
To ensure reliable subscription billing, you must configure a Stripe Webhook pointing to your production backend:
1. In the Stripe Dashboard, go to **Developers > Webhooks**.
2. Click **Add endpoint**.
3. Set the Endpoint URL to: `https://<YOUR_PRODUCTION_DOMAIN>/api/billing/webhook`
4. Select the following events to listen to:
   - `checkout.session.completed`
   - `customer.subscription.deleted`
5. Reveal the **Signing secret** and copy it.
6. Set the `STRIPE_WEBHOOK_SECRET` environment variable in your production environment to this signing secret.

## Twilio SMS Setup (Phase 3)
To enable real phone verification and OTP delivery:
1. Create a Twilio Account and purchase a phone number.
2. Go to **Verify > Services** and create a new Verify Service.
3. Copy the **Service SID** (starts with `VA...`).
4. Find your **Account SID** and **Auth Token** in the Twilio Console homepage.
5. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_VERIFY_SERVICE_SID` in your production environment variables.
6. The backend will use these to securely dispatch OTPs. If omitted, the app will return a graceful "SMS provider not configured" error.

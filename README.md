# FinX - AI Financial Advisor

FinX is an advanced AI-powered financial advisor and career matchmaking engine. It provides deep financial insights, parses bank statements using Gemini Multimodal capabilities, tracks daily streaks and achievements, and offers secure authentication via Firebase and WebAuthn passkeys.

## Development & Local Run

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Required Environment Variables (`.env`):**
   ```env
   GEMINI_API_KEY=your_gemini_api_key
   PORT=3000
   APP_ORIGIN=http://localhost:3000
   RP_ID=localhost
   FINX_DEMO_MODE=true
   ```

3. **Start the Express Backend & Vite Frontend:**
   ```bash
   npm run dev
   ```

## Architecture Notes
- **/api routes** require the Express backend (`server.ts`).
- **Firebase Hosting** alone will not serve `/api` endpoints unless it is connected to a backend like Cloud Run. This app must be deployed as a full-stack Node container or serverless environment.

## Security Notes
- **Payment provider is not configured yet.** Upgrades to premium/elite are currently blocked in production.
- **Real SMS verification is not configured yet.** Phone numbers will require real Twilio or Firebase Phone Auth credentials.
- **Production deployment is not safe** until payment, SMS, Firebase Admin credentials, backend routing, and real AI API keys are configured correctly.

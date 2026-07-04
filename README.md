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

## Deployment Hygiene & Secret Management
> [!WARNING]
> **NEVER** upload, commit, or share your `.env` file or `firebase-service-account.json`. They contain critical production secrets.

- **Local Development:** Create a `.env` file and keep your secrets there. It is explicitly ignored in `.gitignore`.
- **Production:** Use your hosting provider's Secret Manager or Environment Variables settings to inject credentials securely.
- **Leaked Keys:** If you suspect an API key, service account, or token was accidentally committed or exposed, **rotate it immediately** via your provider's dashboard.
- **Clean Deployments:** When packaging your application for deployment (e.g., ZIP file) or review, do **NOT** include the `node_modules/`, `dist/`, or `dist-server/` directories. Reviewers and deployment pipelines should run `npm install` and `npm run build` from scratch to ensure a clean slate.
## Bank Statement Analysis & Privacy
- **AI Requirements:** The `/api/parse-statement` endpoint requires `GEMINI_API_KEY` to function. If missing or if the API fails, the backend will return an error unless `FINX_DEMO_MODE=true` is set, in which case it returns mock data with a visible warning.
- **Upload Limits:** The backend securely parses statements via `multipart/form-data`. The maximum allowed file size is 6MB.
- **Supported Formats:** Only `PDF`, `CSV`, `PNG`, `JPG`, and `WEBP` formats are allowed.
- **Privacy Guarantee:** Uploaded statements are processed purely in-memory on the backend and sent to Gemini for parsing. The files and extracted data are not written to local disk, are not stored permanently, and are not logged to the server console.

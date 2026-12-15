# FinX Beta v0.1

## Deployment

- Production URL: https://finx-vert.vercel.app
- Vercel is linked to `suhaib458/FinX`, with `main` as the production branch.
- Vite builds the client to `dist/client`. The Express API runs from `api/index.ts`.
- Node 22 and Firebase Admin 13 are pinned for runtime compatibility.
- Git pushes trigger Vercel deployments. GitHub Actions runs build, TypeScript, authentication-denial and browser smoke checks.

## Configuration still required

Set these in Vercel Project Settings → Environment Variables for Production. Keep private values sensitive and never commit them.

- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` from a service account for the Firebase project in `firebase-applet-config.json`.
- `GEMINI_API_KEY` for the AI provider. Configure billing and usage limits with the provider as appropriate.
- `APP_ORIGIN=https://finx-vert.vercel.app` and `RP_ID=finx-vert.vercel.app` are configured.
- Keep `FINX_ALLOW_LOCAL_AUTH_BYPASS=false` and `FINX_DEMO_MODE=false` in production.
- Stripe and Twilio are optional integrations. Configure only after deciding to enable real payments or SMS and their associated costs.

In Firebase Authentication, enable the desired sign-in providers and authorize `finx-vert.vercel.app`. Review and deploy `firestore.rules` to the named database in the client configuration and `storage.rules` to the correct bucket. Confirm actual deployed rules before allowing real financial data. Redeploy Vercel after setting secrets.

## Verification and limits

- The Vite build, TypeScript check, and unauthenticated API denial tests run in CI.
- A successful health response confirms the function is running. Provider flags indicate initialization only and do not prove external service access.
- Use a dedicated test Firebase account and synthetic transactions for end-to-end sign-in, cross-user isolation, uploads, AI, and passkey tests after configuration.
- The active web application uses Firebase. PostgreSQL/Drizzle exists under `src/db` but no active API integration has been verified.
- Serverless in-memory rate limiting is per instance. Use a shared rate limiter before opening costly endpoints to broad traffic.
- Local browser storage includes family and card-related state. Review account isolation, data retention, and card handling before using real financial information.
- Card and statement uploads may contain sensitive data sent to Gemini. Use synthetic inputs until data handling and provider terms have been reviewed.
- Stripe, Twilio, actual login, live Firestore rules, and real provider calls remain unverified without credentials and test accounts.

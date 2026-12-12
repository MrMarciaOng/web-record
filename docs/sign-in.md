# Optional Google sign-in

Without an identity provider, the recorder opens in guest mode. Signed-in users also land on the recorder. Videos stay in the current tab for both groups. Signing in does not upload videos or grant camera, microphone or screen access.

## Configuration

1. Create a Google OAuth web application following the [NextAuth Google provider guide](https://next-auth.js.org/providers/google). Register each exact callback address. For local development the default is `http://localhost:3000/api/auth/callback/google`. For deployment use `https://<your-host>/api/auth/callback/google`.
2. Set all four values below on the server. For local development use `.env.local`. Keep credentials out of source control and client-facing variables.
3. Restart the app. Open the origin you configured, then choose **Sign in with Google**. A successful login returns to `/`. Changing ports requires updating both the registered callback and the app URL.

| Variable | Value |
| --- | --- |
| `NEXTAUTH_URL` | The exact public app origin, e.g. `http://localhost:3000` locally. Use HTTPS in production. |
| `NEXTAUTH_SECRET` | Generate once with `openssl rand -base64 32` and share it across server instances. Rotating this value invalidates sessions. |
| `GOOGLE_CLIENT_ID` | Web client ID from Google |
| `GOOGLE_CLIENT_SECRET` | Matching web client secret |

## Expected behavior

- A [NextAuth session](https://next-auth.js.org/configuration/options#session) uses an encrypted cookie with a rolling 30-day lifetime. Reloading or returning to the tab checks the session without redirecting an active recording.
- The sign-out button beside the user's name returns to guest mode. Account actions are disabled while recording or when the app has an unsaved take.
- If sign-in is cancelled, dismiss the message and retry or continue recording as a guest.

## Validation

Run `npm run test:e2e -- tests/account.spec.ts` to check the browser's form submissions, return path, session restoration and cancelled login with mocked responses. To verify a deployment, complete a real Google sign-in, reload the recorder, then sign out and check that the guest recorder remains available.

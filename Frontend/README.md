# Mashora Mobile

Arabic RTL mobile client for Mashora, built with Expo Router and TypeScript. The client uses the Django API contract exposed under `/api/v1`, stores rotating access and refresh tokens with Expo SecureStore, and sends chat messages through REST while receiving chat/status events over a JWT-authenticated WebSocket.

## Run locally

1. Start the backend and its dependencies from `../Backend`.
2. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the machine address reachable from the target device:
   - Android emulator: `http://10.0.2.2:8000/api/v1`
   - iOS simulator: `http://localhost:8000/api/v1`
   - Physical phone: `http://<computer-LAN-IP>:8000/api/v1`
3. Install packages and start Expo:

   ```sh
   npm install
   npx expo install --fix
   npx expo start
   ```

For local backend mock payments only, set `EXPO_PUBLIC_ENABLE_MOCK_PAY=true`. Do not enable this in production builds. The backend mock-pay route is available only in development. Set `EXPO_PUBLIC_EAS_PROJECT_ID` to the Expo EAS project ID before requesting push notification registration; remote push requires a development or production build with Expo push credentials.

## RTL and Arabic display

`src/i18n/rtl.ts` enables RTL before the app renders. React Native applies `forceRTL` after a full app restart; restart the development app after the first launch if the layout has not flipped yet. Shared fields and text styles set right alignment and RTL writing direction. Currency uses EGP formatting, consultation numbers use Latin digits for stable reference IDs, and dates are displayed in Cairo time while API timestamps remain UTC.

The interface uses a light neutral canvas, bordered white cards, deep navy actions, warm gold accents, and Arabic status labels. System Arabic fonts are used so the app can render without downloading font assets.

## API surface used

- OTP request/verify, refresh and logout, plus `/me`.
- Client consultation create/list/detail/cancel/rate and lawyer feed/accept/list/complete.
- Payment start/status, uploads presign/PUT/confirm/download, and notifications/device registration.
- Paginated messages over REST; authenticated chat events over `/ws/chat/<consultationId>/`.

The OpenAPI YAML was not present in the repository when this client was added. Request and response types match the backend implementation and the written Mashora API contract. `page_size` is sent using the backend's exact query parameter name.

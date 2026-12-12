# Daylight Personal Dashboard

A lightweight personal dashboard built with plain HTML, CSS, and JavaScript. It does not need a build step or any installed packages.

## Files

- `index.html` contains the page structure and dashboard views, including today's calendar agenda.
- `styles.css` controls the colors, layout, and responsive behavior for phones and desktop screens.
- `app.js` handles navigation, tasks, notes, reminders, local saving, prayer-time lookup, and read-only Google Calendar access.

## Run it

1. Open `index.html` in a modern browser to use the dashboard.
2. Allow location access when prompted if you want local prayer times. Prayer times are requested from the AlAdhan service, so that feature also needs an internet connection.

Some browsers only allow location access on secure pages. If opening the file directly does not show a location prompt, you can serve this folder on your own computer if Python is already installed:

1. Open a terminal in this folder.
2. Run `python -m http.server 8000` (on some systems, use `python3 -m http.server 8000`).
3. Open `http://localhost:8000` in your browser.
4. Stop the server with `Ctrl+C` when you are finished.

This uses Python's built-in web server; it does not install anything or publish your files online.

## Your data

Tasks, notes, reminders, and your chosen prayer-times city are saved in this browser's local storage. They remain after closing and reopening the app in the same browser. They are not synced to another device, and clearing the browser's site data will remove them. Choose **Choose city** to enter a city and country, or **Use my location** to switch back to device location. Prayer times are fetched from AlAdhan; coordinates are sent when using device location, while city and country are sent when using a manually selected city.

## Google Calendar

The dashboard requests read-only access to events on your primary calendar. Swipe right for the previous day or left for the next day in the dashboard agenda, or use its arrow buttons. The Workspace Calendar month view displays Google events after you connect. The visible month's event details are cached in this browser so they remain visible after a refresh.

### Optional automatic sync backend

GitHub Pages remains the public static dashboard. The optional Worker in `cloudflare/worker.js` refreshes Google's short-lived access token on the server, so the dashboard can reload events automatically after the first setup. The Worker stores only an AES-GCM encrypted refresh token in D1; the encryption key and Google client secret are Cloudflare Worker secrets. The browser stores a long-lived session token in its local storage. Do not publish the Google client secret, refresh token, or encryption key in this repository or send them in chat.

This is a one-person setup. Requests to the backend are restricted to the Daylight site origin and require the private browser session token. Clearing this browser's site storage removes that session, so connect Google again from that browser. To fully revoke backend access, delete the D1 `google_credentials` row and `sessions` rows, then revoke Daylight from your Google Account's third-party connections.

#### 1. Create the Cloudflare database

1. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/).
2. Open **Storage & databases → D1 SQL Database** and create a database named `daylight-calendar`.
3. Open its **Console**, paste the contents of `cloudflare/schema.sql`, and run it. This creates the small tables used for the encrypted Google token and browser sessions.

#### 2. Create the Worker

1. In Cloudflare, open **Workers & Pages → Create application → Create Worker**. Give it a name such as `daylight-calendar` and deploy the starter Worker.
2. Open **Edit code**, replace the starter code with all of `cloudflare/worker.js`, and deploy again.
3. Copy the Worker URL, for example `https://daylight-calendar.<your-account>.workers.dev`. Check that opening `<worker-url>/health` displays `{"ok":true,"service":"daylight-calendar"}`.

#### 3. Connect D1 and set Worker variables

In the Worker **Settings → Bindings**, add a D1 database binding named `DB` and select `daylight-calendar`.

In **Settings → Variables and Secrets**, add these plain-text variables:

- `GOOGLE_CLIENT_ID` — your Google OAuth client ID (ends in `.apps.googleusercontent.com`)
- `GOOGLE_REDIRECT_URI` — your Worker URL followed by `/oauth/callback`, for example `https://daylight-calendar.<your-account>.workers.dev/oauth/callback`
- `ALLOWED_GOOGLE_EMAIL` — the exact Google Account email address allowed to connect. The Worker checks this before saving any calendar token.

Add these as **secrets**, not plain-text variables:

- `GOOGLE_CLIENT_SECRET` — from the same OAuth web client as the client ID
- `TOKEN_ENCRYPTION_KEY` — a fresh 32-byte random key encoded as Base64

To generate the encryption key on Windows without installing anything, open PowerShell and run:

```powershell
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 32
$rng.GetBytes($bytes)
[Convert]::ToBase64String($bytes)
$rng.Dispose()
```

Copy the printed value directly into Cloudflare's `TOKEN_ENCRYPTION_KEY` secret. Do not put it in the repository or dashboard app.

#### 4. Add the Worker callback in Google Cloud

1. Open **Google Cloud Console → APIs & Services → Credentials** and edit the existing OAuth web client.
2. Keep the authorized JavaScript origin `https://iftikhar9980.github.io` for the old direct-connection option.
3. Add the exact value of `GOOGLE_REDIRECT_URI` to **Authorized redirect URIs**, then save.
4. Confirm the Google Calendar API is enabled and the OAuth consent screen includes the read-only scope `https://www.googleapis.com/auth/calendar.events.owned.readonly`. The Worker also asks Google for the standard `openid` and `email` identity scopes so it can enforce `ALLOWED_GOOGLE_EMAIL`. Add your Gmail address as a test user if the app is in Testing.

For ongoing refresh, Google issues refresh tokens for only seven days while an external OAuth app is in Testing. Google's OAuth docs say Testing tokens expire after seven days for Calendar scopes. Moving a personal app to **In production** avoids that Testing limit, but Google may show an unverified-app warning; Google lists personal use as a possible verification exception. Tokens can still be revoked or expire after a long period of inactivity. Review Google's [token expiration rules](https://developers.google.com/identity/protocols/oauth2) and [personal-use verification guidance](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification) before changing this status.

#### 5. Connect Daylight once on each browser

1. Open the Daylight dashboard and tap **Set up automatic sync**.
2. Paste the base Worker URL (without `/auth/start` or `/oauth/callback`) and tap **Save & connect**.
3. Sign into your Google account and approve read-only access to your primary calendar. Google returns you to Daylight.
4. Daylight saves a session on this browser and loads events automatically on later visits. To connect another phone or browser, repeat these steps there.

The free Cloudflare plan currently has daily Worker and D1 limits (100,000 Worker requests/day; D1 includes 5 million rows read/day and 100,000 rows written/day). This personal dashboard should use far less, but once a free daily database limit is reached, D1 requests wait until the next reset. See [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [D1 pricing and limits](https://developers.cloudflare.com/d1/platform/pricing/).

## Beginner note

You can change the text and page structure in `index.html`, the visual design in `styles.css`, and the app behavior in `app.js`. The app runs directly in the browser, so there is no compilation step.


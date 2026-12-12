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

The dashboard requests read-only access to events on your primary calendar. It fetches the selected day's events directly from Google in the browser; swipe right for the next day or left for the previous day, or use the arrow buttons. Event details and the short-lived access token are not saved by the dashboard. The OAuth client ID is saved only in this browser, so enter it again on another device. The access token is held in memory and you may need to reconnect after reopening the page.

To set it up, create a Google Cloud project, enable the Google Calendar API, configure the OAuth consent screen for your Google account, and create an OAuth client ID for a web application. Add `https://iftikhar9980.github.io` as an authorized JavaScript origin. Do not put a client secret in this static site. On the dashboard, tap **Connect Google Calendar**, enter the client ID, and approve the read-only calendar access prompt.

## Beginner note

You can change the text and page structure in `index.html`, the visual design in `styles.css`, and the app behavior in `app.js`. The app runs directly in the browser, so there is no compilation step.


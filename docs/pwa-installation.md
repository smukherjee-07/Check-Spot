# Check Spot PWA installation

Check Spot can be installed from a supported Chromium browser after it is hosted over HTTPS or opened from `localhost`. A service worker cannot be installed from a `file://` URL.

## Android Chrome

1. Open the Check Spot HTTPS address in Chrome and wait for the first load to finish.
2. Open Chrome's menu and choose **Install app** or **Add to Home screen**.
3. Confirm the app name and add it. Launch Check Spot from the new home screen icon to use standalone display mode.

## Desktop Chromium

1. Open the Check Spot HTTPS address in Chrome or Edge and wait for the first load to finish.
2. Select the install icon in the address bar, or open the browser menu and choose **Install Check Spot**.
3. Confirm the installation. The app opens in its own window.

The browser controls the exact install prompt wording and availability. A browser may not offer installation until the site meets its current installability checks.

## Offline use and updates

After the first successful load, the app shell and local static assets are precached. Tasks, notes, settings, and reminder data continue to live in IndexedDB. When a new version is waiting, Check Spot offers an **Update** action. Finish or save open work and close active dialogs before applying it; then select **Update** to reload into the new version.

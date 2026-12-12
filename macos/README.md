# Threadline for macOS

A native Swift menu-bar companion for a self-hosted Threadline / issue-tracker server: a persistent issue composer, and native macOS notifications for your Threadline notifications. Requires **macOS 13 Ventura or newer** and a server containing the **`/new` route** added alongside this app; notifications need **server 0.45.0** or newer (migration 37). No third-party Swift dependencies.

## Download

Get the universal Apple Silicon / Intel build from [GitHub Releases](https://github.com/ricsam/threadline/releases) (tags `macos-<version>`). The composer works with server 0.22.0 or newer; native notifications, added in app 0.45.0, need server 0.45.0 or newer, and Settings reports a server without notifications. The release notes identify whether each build is notarized; the 0.22.0 and 0.45.0 downloads are ad-hoc signed, **not notarized**. Replace an existing copy in place (same location and bundle identifier) to keep its settings, login and Open at Login registration.

## Build and install

On a Mac with Xcode (or its command-line tools):

```sh
bash macos/scripts/build-app.sh
open macos/build
```

Copy `Threadline.app` into `/Applications` or `~/Applications`, then open it. It runs only in the menu bar, not the Dock. Open the package in Xcode with `open macos/Package.swift` for development; use the bundled `.app`, **not `swift run`**, to test Open at Login and persistent application identity.

The script builds for the current Mac. To build for both Apple Silicon and Intel:

```sh
UNIVERSAL=1 bash macos/scripts/build-app.sh
```

The build generates a full-resolution `.icns` app icon (Thread Violet `#7050D9` tile, white line and thread, pale violet `#DDD5FE` knot) and a light/dark-adaptive menu-bar template from the Threadline brand mark (`brand/src/logo.mjs`). The vector generator is `scripts/generate-icons.swift`.

Build output and Swift caches are ignored by Git. The stable bundle identifier is `app.threadline.macos`; keep it stable to retain settings and WebKit storage between upgrades.

## First launch

1. Settings opens automatically until a server has been saved.
2. Enter the server's HTTPS **origin**, e.g. `https://issues.example.com` (no `/new`, subpath, query, credentials, or fragment). HTTP is permitted only for `localhost`, `127.0.0.1`, and `::1` during development.
3. Save and choose **Create issue**, or click the menu-bar icon.
4. Sign in within the popover. Local login and compatible OIDC providers use the app's persistent WebKit cookie store, separately from your normal browser. No password is stored in preferences.

The popover is up to **640×800 points**, anchored under the status item and reduced to fit the display. Click outside, click the icon again, or use the close control to hide it. Its web view stays alive, including any unsaved draft. Choose a project and optional board lane, write an issue, and use **Create issue** or **⌘Return**. Successful creation resets the editor for the next issue. **View issue** and **Open workspace** open in your default browser without replacing the composer; that browser may need its own login.

The toolbar shows the current web origin (including identity providers), reload, open-browser, settings, and hide controls. File attachments use the native file picker. Reload and Quit ask for confirmation because unsaved drafts are held in memory, not saved to disk. Changing server also warns before discarding a draft. Existing per-origin cookies are not copied to the new server.

## Settings and menu

Right-click (or Control-click) the menu-bar icon for **Create Issue**, **Open Workspace in Browser**, **Open Notifications** (with the unread count), **Mark All Notifications as Read** (while any are unread), **Settings…**, and **Quit**. The popover also has a settings button. **⌘,** opens native settings while the app is active.

- **Server URL:** change the deployment without rebuilding the app. Only the origin is stored in UserDefaults.
- **Open at Login:** uses `SMAppService.mainApp`, not a shell script or LaunchAgent. It defaults off. macOS may require approval under **System Settings → General → Login Items**; Settings reports the actual OS registration state and links there when approval is needed. Install the bundle at a stable location before enabling it. Startup stays quiet once configured. Disable this setting before uninstalling the app.
- **Global shortcut:** defaults to **⇧⌘N**. Click the shortcut button, then press Command, Control, or Option plus a key (optionally Shift). Escape cancels recording. **Clear** disables it; **Reset** restores the default. A failed/conflicting registration reports an error and retains the previous shortcut. Uses Carbon hot-key registration, so it works from other apps without Accessibility/Input Monitoring permissions. The binding records a physical key position; its label reflects the keyboard layout used when recording.

## Notifications

While the app runs and you are signed in to the composer, it follows your [Threadline notifications](../docs/guides/notifications.mdx) and shows new ones as native macOS notifications: someone mentioned you, or an issue you are mentioned in changed or got a comment. Each shows the headline (for example **Alice commented on !12**), the issue title and the comment excerpt; notifications of one issue are grouped in Notification Center.

- **Click a notification** to open its issue in your default browser. The app marks it as read on the server, so the browser tab, other tabs and the bell all update.
- Reading notifications anywhere (opening the issue, **Mark as read** or **Mark all as read** in the browser, or the menu item here) removes them from Notification Center.
- The **menu-bar icon shows a dot** while you have unread notifications, and its tooltip and right-click menu show how many.
- New activity arrives within seconds through the same long-poll the web app uses. At most five banners appear per minute; more activity is counted in one **N more Threadline notifications** banner that opens the Notifications page. After sleep or a restart the app catches up from where it stopped, within the same limit; activity older than a day is only counted. The first launch, and the first connection after signing in, never replay old notifications.
- **Settings → Notifications → Show notifications** turns this off (on by default). Settings also shows whether the app is connected, needs you to sign in, or talks to a server without notifications. macOS asks for permission the first time; if you declined, use **Open Notification Settings** or **System Settings → Notifications → Threadline**.

The app uses the composer's WebKit login for these requests and keeps no separate credential: signing out of the composer stops notifications and clears delivered ones, and signing in resumes them within seconds. Only cookies of the configured server are sent, and only to it. Notifications appear only while the app runs; there is no push service.

## Sessions and security

- Uses `WKWebsiteDataStore.default()` for on-disk cookies/local storage. Hiding and reopening never reloads the page. Quitting and relaunching retains login while the server session is valid.
- The server currently expires sessions after **7 days**; this app does not bypass expiry, logout, revocation, or authentication policy. Sign out using the composer account control. Clear data through normal macOS app-data management if removing the installation entirely.
- OIDC runs inside the web view and returns to `/new`. Some providers disallow embedded browsers or need unsupported platform authentication. Such providers need a local Threadline account for this version; an external-browser token handoff is not implemented. Opening the browser does **not** transfer authentication cookies to the app.
- Standard TLS certificate checks and App Transport Security remain enabled. There is no certificate bypass, arbitrary file navigation, or JavaScript-to-native privileged bridge. Only HTTPS (and loopback HTTP for development) is permitted. The native origin display helps identify the server/provider before entering credentials.
- Unsaved drafts survive hiding, not process termination, a web-content crash, reload, logout, or a server change. Reload after a network failure returns to `/new` rather than replaying a possibly consumed authentication callback.

## Distribution

By default the build script **ad-hoc signs** a local development app. That is not a notarized public release; Gatekeeper may block a downloaded copy. Do not disable Gatekeeper globally.

For distribution, use your own Developer ID Application identity:

```sh
SIGNING_IDENTITY='Developer ID Application: Your Name (TEAMID)' \
  UNIVERSAL=1 bash macos/scripts/build-app.sh

ditto -c -k --keepParent macos/build/Threadline.app macos/build/Threadline.zip
xcrun notarytool submit macos/build/Threadline.zip --keychain-profile YOUR_PROFILE --wait
xcrun stapler staple macos/build/Threadline.app
# Recreate the archive after stapling.
ditto -c -k --keepParent macos/build/Threadline.app macos/build/Threadline.zip
```

The signing identity/profile come from your own keychain. Credentials are never embedded in the repository. The app enables Hardened Runtime when Developer ID signed; it is not App Store sandboxed. Automatic updates and an App Store release are not included.

## Verification checklist

Verification is manual UI testing only; there are no automated test targets. Use a development server and disposable workspace for behavior checks rather than modifying real issues. Before distributing a signed build, verify on a physical Mac:

- Configure a server, sign in, create with attachments, create again, and view the result in the browser.
- Hide/show a draft via icon, outside click, and shortcut from another app.
- Quit/relaunch and check session persistence; expire/revoke a session and check login recovery.
- Record, cancel, clear, and conflict a shortcut; reopen settings and relaunch.
- Enable/disable Open at Login, approve in System Settings if necessary, and sign out/in to macOS.
- Test popover positioning on short displays, multiple monitors, and full-screen Spaces.
- Test the deployment's actual OIDC provider. Embedded-browser compatibility is provider-dependent.
- Allow notifications when asked; have another account mention you, comment on and close an issue you are mentioned in, and check the banners, grouping per issue, the menu-bar dot and its count. Click a banner (opens the issue, marks it read); mark another read in the browser and check that it leaves Notification Center.
- Sign out in the composer (notifications stop, Settings says to sign in), sign in again, sleep and wake the Mac, and turn **Show notifications** off and on.

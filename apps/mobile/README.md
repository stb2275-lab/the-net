# THE NET mobile app

The iPhone and Android app for THE NET, built with Expo SDK 58 and Expo Router. It runs on the same API, database and accounts as TheNetDFW.com, so a post, revenue report, RSVP, message or draft made in the app shows on the website and the other way round.

## Screens

Five tabs, as the platform specification sets out: Home, Social, Discover, Messages and My Business, with a Create Post button on Home and Social.

Home shows the Spotlight of the Month from the app channel (`/v1/spotlight/features?channel=app`), so a spotlight with Mobile application visibility turned on appears here automatically when the scheduler publishes it, and one with it turned off does not. Below it are the Member-to-Member Revenue network total (shown from three reporting businesses, the website rule), current sponsors marked as sponsored, and upcoming events.

My Business holds the business's CRM (contacts with search, a contact's timeline, tasks and opportunities, calling or emailing a contact, logging a note, call, meeting or email, adding tasks with due dates, adding a contact with a duplicate check, and the pipeline totals for owners and managers), the storefront (every listing with its status, a new listing saved as a draft, publish and take down through the same checks as the website), business numbers (Member-to-Member Revenue and networking figures by period with the definition behind each figure, a twelve month chart, the Growth Advisor findings and week plan, and the monthly reports sent to the member), the AI assistants (shown as off until an administrator approves the AI provider; the member can see the exact data an assistant would be given, and every answer is a draft), Member-to-Member Revenue (report revenue from a member business, see what you reported and what others reported from you; every report is added up as entered and is information only), referrals, the digital business card with its QR code, QR scanning, my events, drafts, notifications and settings. Long lists (the feed, the member directory, CRM contacts and storefront listings) load a page at a time with a Load more button.

Settings includes the account deletion request: it warns a member who is the only owner of a business, asks for confirmation, signs out the member's other devices, shows the open request and lets the member cancel it until THE NET's office completes it.

Other screens: sign in, create account, forgot password and authenticator code; Spotlight with history; member business pages with Message; events with RSVP and add to calendar; posts with comments; conversations; business card scan with contact exchange.

The app's screen paths match the website (`/c/<token>`, `/m/<slug>`, `/events/<id>`, `/social/p/<id>`, `/spotlight`), so links and QR codes from TheNetDFW.com open the matching screen through universal links (iOS associated domains) and Android app links, and `thenet://` links work the same way.

## Device features

Session tokens are kept in the iOS Keychain or Android Keystore (expo-secure-store) and sent as a bearer token with `client: "mobile"`. Face ID or fingerprint unlock is optional (expo-local-authentication). Push notifications register the device's Expo push token with `/v1/notifications/devices`; THE NET sends nothing until an administrator turns communications on. Posts can carry photos and videos from the library or recorded with the camera; large videos upload in 10 MB parts and resume after a dropped connection. A post being written is saved on the phone as it is typed (offline drafts); Save draft stores it on the server so it can be finished on the website, and website drafts open in the app from My Business, Drafts. English and Spanish follow the phone's language and can be changed in Settings.

Payments are not taken in the app. A paid event ticket sends the member to TheNetDFW.com, because Apple and Google set their own rules for digital purchases inside apps and those must be checked before any in-app payment is added.

## Running it

From the repository root, with the API running on port 4000:

    pnpm install
    cd apps/mobile
    EXPO_PUBLIC_API_URL=http://<your computer's LAN address>:4000 pnpm start

Scan the QR code with Expo Go, or press `w` for the web preview. Settings read at build time: `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_WEB_URL` (default https://thenetdfw.com), `EXPO_PUBLIC_ASSOCIATION` (default the-net) and `EXPO_PUBLIC_EXTRA_LINK_HOSTS` (extra hosts whose links open in the app, for local testing). For the web preview, add `http://localhost:8081` to the API's `CORS_ORIGINS`.

## Tests

    pnpm test                       # unit tests: links, amounts, tally rule, both languages
    pnpm typecheck
    pnpm export:web                 # web build used by the end-to-end run
    node --test test/e2e/app.e2e.mjs

The end-to-end run drives the app at an iPhone 14 viewport against a live local API and a development database. `test/e2e/fixture.mjs` creates the test records through the real API (members, an approved spotlight shown in the app and one shown on the website only, an approved public event, a business card, revenue reports) and refuses any database other than thenet_dev, thenet_test or thenet_load. Set `SHOTS_DIR` to save screenshots.

## Store release

Nothing is submitted to the App Store or Google Play from this repository. Release needs an Apple Developer Program membership, a Google Play developer account, an Expo (EAS) project id for push notifications and builds, app icons and store listings, a privacy policy URL, and the domain association files on thenetdfw.com (`/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`). The bundle identifier and Android package are `com.thenetdfw.app` and can be changed before the first store submission.

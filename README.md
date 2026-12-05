# NMS Alphabet Translator

**Live:** [translator.nomansskyhub.app](https://translator.nomansskyhub.app)

Write in the alphabet of *No Man's Sky*, decode it back to English, or read a portal address straight from a screenshot. Free, no account, and it installs as an app on phones and desktops.

Part of the [No Man's Sky Hub](https://nomansskyhub.app) family of fan tools.

![NMS Alphabet Translator home screen](screenshots/01-home.jpg)

**Contents** — long sections are folded; tap to open.

- [What it does](#what-it-does)
- [New here? Take the tour](#new-here-take-the-tour)
- [How it's built](#how-its-built)
- [Credits](#credits)
- [Using this code?](#using-this-code)
- [Licence](#licence)

<!-- folded -->

## What it does

<details>
<summary>▸ Tap to open</summary>

- **Text to NMS font.** Type and see your words rendered live in the NMS alphabet, then copy them.
- **NMS font to text.** Tap glyph tiles to build a word and read it back in English.
- **Thirteen languages.** English, Español, Deutsch, Nederlands, Polski, Français, Português (Brasil), Italiano, Русский, Українська, 简体中文, 日本語 and 한국어 — the same list as every Hub site. Accented and non-Latin text is converted to A–Z automatically. The language list follows the choice shared by the whole No Man's Sky Hub family (pick it on any site and this page follows, and the other way round). Names, glyphs and portal addresses stay as they are. It uses `lang.js`, the same file on every site, with packs in `lang/`. When you pick a language, an anonymous count of which one goes to the site's cookie-free GoatCounter stats, so we can see which languages people use.
- **Always the newest version.** An installed app on a phone isn't reloaded when you switch back to it, so it could keep showing an old version until it was closed and reopened. Now, each time you come back to it (and every 30 minutes while it stays open), it checks for a new version. If one is live, a small bar says “New version ready · tap to update”, in your language. One tap reloads in place; × hides it. It never reloads by itself, so nothing you're in the middle of is lost. It lives in `nms-update.js`, the same file on every site.
- **⟳ Refresh.** In the installed app there's no browser reload button (and pull-to-refresh doesn't work everywhere), so a small ⟳ button sits next to the language list. Tap it and it checks for a new version and reloads in place, on the same view. It only shows in the installed app. After a big batch of updates, the first open on that day says “✓ Updated · that's the last update today”, so nobody wonders if more pop-ups are coming. The old nms-alphabet-translator.netlify.app address now sends search engines here with a permanent (301) redirect.

  <img src="screenshots/08-update-bar.jpg" alt="The update bar at the bottom of the page on a phone: New version ready, tap to update, with a close button" width="390">

- **Patch notes after a big update.** After you tap the update bar (or the first time you open a new version) a short pop-up says what changed, with NEW / IMPROVED / FIXED tags: a scan line sweeps down the screen and the panel appears behind it. It shows once per version, in your language, and only the newest notes if you skipped a version. The "already seen" mark is a small shared cookie, `nms_pn`, kept for 7 days across all six sites, holding only the release date (like the language cookie), so moving from one site to the next doesn't repeat the same pop-up.

  <img src="screenshots/10-patch-notes.jpg" alt="The patch notes pop-up on a phone: System update received, Patch notes with the version, and the list of changes with NEW and IMPROVED tags" width="390">

- **Portal glyph reader.** Drop, paste or pick a screenshot showing the 12 portal glyphs in a row (photo mode, a discovery page, a Reddit post), or tap **Scan with camera** and point your phone at the screen: like a bank-card scanner, the moment the boxes turn green it snaps a quick burst of frames, keeps the sharpest and reads those, so you only need to hold still for a blink. The camera view shows 12 boxes: line up one glyph in each box and every box is read on its own, so glyphs that touch are kept apart. If the picture also shows the galaxy (for example "GALAXY 1. Euclid" on the Map's keypad), the galaxy is read and set too. The game's own boxed glyph bar works too. It finds the row, matches each glyph against the 16 portal glyph shapes, and marks any it isn't sure of in amber so you can tap to fix them. Then open the address on the [Galactic Map](https://map.nomansskyhub.app) or dial it on the Hub. Everything runs in your browser; the image is never uploaded (reading the galaxy name downloads a small text-reading engine the first time, but the picture stays on your device). If it can't find the row, drag a box around the glyphs. You can also tap the glyphs in yourself: the keypad is folded behind **Tap the glyphs yourself** (tapping an empty glyph box opens it), and closes again once all 12 are in. You can also type or paste the hex address straight into the **Hex** box (handy for fixing a glyph the camera misread): each digit updates its glyph box, and a `?` leaves one empty.
- **Easier to find, and now many at once.** A strip under the tabs ("Got a portal screenshot? Read the glyphs") opens the portal glyph reader, and you can drop several screenshots in one go to read a whole list of addresses.

<img src="screenshots/12-portal-reader-strip.jpg" alt="The Alphabet Translator on a phone with the new strip under the tabs: Got a portal screenshot? Read the glyphs" width="300"> <img src="screenshots/13-patch-notes-v38.jpg" alt="The v38 patch notes pop-up on a phone: You told us you couldn't find it, the portal glyph reader is brought to the front" width="300">

<img src="screenshots/14-portal-glyphs-pet.jpg" alt="The Portal glyphs tab on a phone after reading a screenshot: the glyph boxes, hex, galaxy and the planet tile with the Xenodex pet line (Pet: Bug #88, Data: Xenodex), then Open on Galactic Map" width="300">
- **Planet tile.** Once 12 glyphs are in, a tile under the hex and galaxy shows the planet that address lands on: its picture, real name, type, weather, sentinels, fauna and flora counts, the system it's in, and the address as glyphs. The data comes from [NMS Almanac](https://nmsalmanac.com), looked up through the Galactic Map's server so the Almanac key never reaches your browser. If a traveller has edited that planet on the Galactic Map, their edit is shown instead. Under it, **🖼 Planet card** gives you the Almanac's own picture of that planet (disc, name, facts, galaxy and glyphs): on a phone it opens the share sheet so you can send it to a chat, elsewhere it opens the picture to save.

  ![Planet tile under the hex and galaxy: Horimalas Beta, Overgrown Planet, Lethal Humidity Outbreaks, sentinels, fauna and flora, the address as glyphs, then the Open on Galactic Map button and the folded keypad](screenshots/06-planet-tile.jpg)
- **Reference chart.** Every letter, digit, period and colon side by side with its glyph. It opens on your first keystroke and folds away when you clear the box.
- **How it works · FAQ.** A folded box under the chart (closed until you tap it) answers the common questions: what the NMS alphabet is, how to write and decode it, how to read portal glyphs from a screenshot, whether it translates Gek, Korvax or Vy'keen (it doesn't, those are learned in game), and whether it's free. It's in all eight languages, and the same questions are in the page's search data so Google can show them as answers.
- **Installable app** that also works offline.
- **Calm mode.** A small **Calm** switch in the bottom-left corner swaps the patterned and image backgrounds for a plain dark one, for anyone who finds the page busy. It's shared across the whole No Man's Sky Hub family (one switch turns it on for every site) and lives in `calm.js`.

![Live translation with the alphabet reference chart open](screenshots/02-translate-and-chart.jpg)

![Portal glyph reader: a phone photo of the Galactic Map keypad read as 101BE646D310, galaxy Calypso](screenshots/03-portal-glyph-reader.jpg)

<img src="screenshots/04-camera-scan.jpg" alt="Scan with camera: line up one glyph in each of the 12 boxes" width="300">

### Camera snap for shaky hands

Scanning used to need the phone held still for a second or more. Now it works like a card scanner:

- **Auto snap.** As soon as the 12 boxes turn green, it grabs about 8 frames in half a second, keeps the 3 sharpest and lets them vote, then freezes the picture and fills in the glyphs.
- **Shutter button** (the big round one). Snap whenever you like. If it can't line the row up, the sharpest frame opens below so you can drag a box round the glyphs, like with a screenshot.
- **3 s timer.** Tap the shutter and it snaps 3 seconds later, so the tap itself doesn't shake the picture. Tap again to cancel. Your choice is remembered.
- **Steadiness meter** under the boxes: red, amber, green. It goes green when the picture is sharp and still.
- **Zoom** slider (the camera's own zoom where the phone has one) and a **Torch** button on phones that have a light.
- **↻ Rescan** under the frozen picture reopens the camera.

Nothing is ever saved to your gallery or uploaded: the snapped frames live only in the page's memory and are gone when you leave it.

<img src="screenshots/09-camera-snap.jpg" alt="Camera view with the steadiness meter, zoom slider, torch, 3 s timer, shutter and cancel buttons" width="560">

<img src="screenshots/05-languages.jpg" alt="The translator on a phone in English (left) and Français (right)" width="560">

- **★ Reviews & feedback.** The REVIEWS & FEEDBACK button in the footer, above the sister links, opens the same pop-up as the Hub: leave a review (stars, and an "OK to show" switch), report a bug (your device type and browser are added so it can be fixed faster), ask for something new or pick **Other** for a plain question. You can add an email address if you'd like a reply (used only as the email's reply-to, never saved). This site is ticked for you. Everything goes to elegra1965 through the Hub, and nothing shows on the site without his OK. In all 8 languages; the question at the top now reads "What's it about, traveller?".

  <img src="screenshots/10-reviews-feedback.jpg" alt="The Reviews and feedback button in the footer and the pop-up it opens, on a phone" width="560">

  <img src="screenshots/11-feedback-other-reply-email.jpg" alt="The feedback window with four chips (Review, Bug, Idea / request, Other) and the optional reply email, example text" width="360">

- **Share.** Share the translator on X, Reddit or Discord from the footer.

- **New crystal icons.** Every icon on the translator has been redrawn in one faceted crystal style, so all six sites match, and every picture has a text description for screen readers. The icons are toned down a little so they don't shout over the content.

  <img src="screenshots/icons-crystal.jpg" alt="The new crystal icons on the translator: buttons and menus drawn as faceted cyan crystals with amber accents" width="300">

</details>

## New here? Take the tour

First-time visitors get a small **New here? ▶ Take the tour / Dive in** box (shown once, never again). The tour dims the page and spotlights the three modes, the text box, your NMS text, portal glyphs, the alphabet chart and the language picker, one step at a time with Back / Next / Skip. Replay it any time from the **▷ TOUR** button. The phone's Back button closes it, and it's translated into every language the site offers. Shared `nms-tour.js`, the same file on every nomansskyhub.app site.

**Back to top.** Once you scroll down, a teal ⇧ arrow appears in the bottom-right corner. Tap it to glide back to the top (instant with reduced motion). It's the same arrow on every No Man's Sky Hub site.

<img src="screenshots/07-tour.jpg" alt="Left: the New here? Take the tour prompt. Right: tour step 2 of 6, Type here" width="560">

## How it's built

A plain HTML/CSS/JavaScript site with no build step. Deployed on Netlify straight from this repo: every push to `main` goes live.

| File | What it is |
|---|---|
| `index.html` | The translator: layout, logic and the embedded alphabet font |
| `hub-skin.css`, `hub-skin.js` | The No Man's Sky Hub look: fonts, atmosphere, glyph header, panels |
| `glyph-reader.js`, `glyph-reader.css` | Portal glyph reader: finds the 12-glyph row, matches shapes, keypad and links to the Map/Hub |
| `glyphs/`, `galaxies.json` | The 16 portal glyph images (also the matching templates) and the 256 galaxy names |
| `sw.js` | Service worker for offline use |
| `manifest.json`, `pwa/` | App install details and icons |
| `alphabet-translator-404.html` | Not-found page |
| `lang.js`, `lang/`, `fonts/` | Language choice and translations, shared by every Hub site |

## Credits

- NMS Alphabet font by seontonppa (built with FontStruct), used with permission
- Planet data in the planet tile comes from **[NMS Almanac](https://nmsalmanac.com)** by Borjomi (u/Fosferus) — thanks for letting the Hub use it

## Using this code?

It's free to use under the MIT licence. If you use any of it in your own project, site, video or post, please credit **elegra1965 / No Man's Sky Hub** with a link to [nomansskyhub.app](https://nomansskyhub.app). The MIT licence also asks you to keep the copyright notice in `LICENSE` with any copied code.

## Licence

The code is MIT licensed (see `LICENSE`). Game names and imagery belong to Hello Games and are not covered by that licence.

*An unofficial, fan-made project. Not affiliated with, sponsored by, or endorsed by Hello Games.*

Built by elegra1965.

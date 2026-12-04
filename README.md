# Sakina

Developed by **Hajj Abdul Hakim** ([@transkim](https://github.com/transkim)).

Duas, dhikr and prayer times for Windows, Android and iPhone. Everything works offline except Quran recitation, which streams.

- **Quran**: the full Quran (Tanzil Uthmani text) with English meaning (M. H. Shakir) and transliteration. Browse by surah or juz, jump to any ayah (e.g. `2:255`), search the English and transliteration, bookmarks, and "continue reading".
- **Recitation**: 10 reciters streamed ayah by ayah from everyayah.com, with the ayah being recited highlighted (deep glowing card in a colour you choose: emerald, gold, rose, sky blue or lilac; coloured text, "Reciting" tag and a progress line), playback that continues in the background (Android media notification with Pause/Stop; iPhone background audio; Windows keeps playing when minimised or in the tray), play from any ayah, repeat an ayah or a whole surah, and continue into the next surah.
- **Dua audio**: 22 morning duas have audio by Sheikh Mishary Rashid Alafasy (used with permission), cut from his morning adhkar recording. Duas from the Qur'an can also play a verse recitation. The evening adhkar that share the morning wording reuse the same recordings. On any dua you can add your own audio file (with start/end) or record your voice, or load a whole **audio pack** from Settings; it stays on your device.
- **Duas**: 131 duas in 15 categories, following Hisnul Muslim (separate morning and evening adhkar, sleep, prayer, Qur'anic duas, forgiveness, hardship, food and fasting, home and travel, illness, family, guidance, death and grief, Hajj and Umrah, everyday). Arabic with vowels, transliteration, English meaning and source. Search, favourites, copy and share, a tap counter for duas recited several times, and **Play all** to listen to a whole category in order, repeating each dua its set number of times.
- **99 Names of Allah**: all 99 names (Tirmidhi order) in Arabic with transliteration and meaning, search, and recitation: Play all highlights each name as it is recited, or tap one name to hear it. A reminder reads them at a time you choose, or straight after the morning or evening adhkar (on Android the names are added to the native adhkar playlist, so they follow even with Sakina closed).
- **Tasbih**: digital counter for 8 common adhkar, with targets (33, 99, 100…), rounds, haptic feedback on Android and a daily total. On Windows, Space or Enter counts.
- **Prayer times**: calculated on the device for any location (GPS, a list of 103 cities, or coordinates), 14 calculation methods, standard or Hanafi Asr, Hijri date (Umm al-Qura) with ±2 day adjustment.
- **Qibla**: bearing and distance to the Kaaba, with a live compass on phones (Android uses the phone's rotation sensor corrected to true north): the Kaaba moves on the arc, it tells you which way and how far to turn, and glows with a buzz when you face the Qibla.
- **Morning and evening adhkar at a set time** (Settings): on Android the recitation plays by itself at the time you pick, even with Sakina closed and the screen off (native alarm + player, re-armed after a restart, Pause/Stop in the notification, a Test button in Settings). On Windows it starts while Sakina is in the tray; on iPhone and the web version it starts while Sakina is open, otherwise a reminder starts it with one tap.
- **Offline recitation**: tap ⬇ Save offline on any surah, or Settings › Save all for the whole Quran (about 1 GB per reciter). Saved ayahs play without internet. Android and iPhone keep the files in the app's storage (native downloader), Windows in the app data folder, and the web version in the browser's storage when everyayah.com allows it.
- **Fasting calendar**: month view with Hijri dates marking Ramadan, Arafah, 'Ashura and Tasu'a, the first days of Dhu al-Hijjah, six days of Shawwal, the white days and Mondays/Thursdays, plus the days not to fast (Eids, Tashreeq); upcoming fasts; expected Ramadan dates with suhoor and iftar times for every day.
- **Zakat**: calculator (cash, mobile money, gold, silver, business goods, debts; nisab by silver or gold; Zakat al-Fitr) and a Give section for MTN Mobile Money, Airtel Money and Visa through hosted checkout links set in `app/js/giving.js` (off until an account is set up).
- **Reminders**: prayer time alerts and a daily dua reminder. Android schedules them with the system; on Windows Sakina keeps running in the tray so they still fire.
- **Dusk** look by default (Sakina green fading into an evening-sky gradient, gold and green accents, glass cards, Poppins font), plus classic light and dark themes; adjustable Arabic text size (Amiri font).
- Prayer screen: current and next prayer with countdown, Qibla arc, Imsak and sunrise, tick off prayers you have prayed, and a bell per prayer to turn its alert on or off.

## Layout

| Path | What |
| --- | --- |
| `app/` | The whole app UI (HTML, CSS, plain JS). Shared by both platforms. |
| `app/js/duas.js` | Dua and dhikr content. |
| `app/js/astro.js` | Prayer time and Qibla calculations. |
| `app/js/quran.js`, `app/quran/` | Quran reader and player; text generated by `tools/build-quran.py`. |
| `src/` | Electron shell for Windows (tray, single instance, notifications). |
| `mobile/` | Capacitor shell for Android (`mobile/android`) and iPhone (`mobile/ios`). `npm run sync` / `npm run sync:ios` copy `app/` into it. |

## Run and build

```bash
npm install
npm start          # run the desktop app
npm test           # data and prayer-time tests
npm run dist:win   # Windows installer (on Windows)

cd mobile && npm install && npm run sync
cd android && ./gradlew assembleDebug   # needs the Android SDK
```

GitHub Actions builds the Windows installer, an Android debug APK and an unsigned iPhone IPA (on a macOS runner) on every push; download them from the run's **Artifacts** section.

## iPhone

**Easiest (plug and play):** open **https://transkim.github.io/sakina/** in Safari, tap **Share**, then **Add to Home Screen**. Sakina then opens from its own icon, full screen, and works offline. No App Store, cable, computer or Apple ID is needed, and it updates by itself. The web version cannot buzz, ring prayer alerts while closed, or play in the background with the screen locked; for those use the native app below.

The `Web app (iPhone)` workflow builds it (`node tools/build-web.js` → `dist-web/`, with a service worker that stores the whole app on the phone) and publishes it with GitHub Pages.

### Native iPhone app (advanced)


The iPhone app is built on a Mac runner in GitHub Actions as `Sakina-unsigned.ipa`. Apple only lets signed apps run, so sign it while installing:

- **Free Apple ID**: on Windows, install iTunes and [Sideloadly](https://sideloadly.io), plug in the iPhone, drag the IPA in and sign in with your Apple ID. Then on the iPhone trust the developer under Settings › General › VPN & Device Management, and turn on Developer Mode if asked. Free signing lasts 7 days; repeat to refresh.
- **Apple Developer Program** ($99/year): sign with your certificate for a year, or upload to TestFlight / the App Store (needs a Mac or a signing step in CI with your certificate as a secret).

## Content

Arabic texts are from the Qur'an and the hadith collections cited on each dua. Transliterations and English meanings were written for Sakina; please report any mistake. Prayer times may differ by a minute or two from local mosque timetables.

## Audio packs

Settings → **Import audio pack** loads many recordings at once. A file is matched to a dua by its name (`m1.mp3`, `m1 Ayat al-Kursi.mp3`, see the ids in `app/js/duas.js`), or by a `pack.json` in the same selection:

```json
{ "track07.mp3": [{ "dua": "j1", "start": 1, "end": 4 }, "z1"] }
```

Imported audio is stored on the device only (IndexedDB) and is never uploaded or added to this repository. Packs made from MyDua (Hisnul Muslim) recordings are for the developer's personal learning use, with permission, and are not distributed with Sakina.

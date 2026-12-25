# Yaadhum (யாதும்)

A personal Android video app for one curious 14-year-old in Tamil Nadu. He watches real YouTube videos, taps "இது என்ன?" at any moment, circles something, and asks. The name is the first word of "யாதும் ஊரே, யாவரும் கேளிர்" (Purananuru 192): every place is my town. So the home screen is a street, every collection is a painted house, and its door opens.

Built by two friends. Not a product: no users to grow, no revenue, no analytics.

## Rules that decide arguments

1. **Tamil and English are equal.** Every string exists in both, lists alternate between them, and both are checked before a change is done.
2. **It must stay free.** Always-free AWS allowances, YouTube's daily quota, Cloudflare's daily AI allowance. If a change could ever cost money, say so before making it.
3. **Curiosity over watch time.** No autoplay chains, streaks, badges or "don't stop now" messages. One pick in four comes from a house he hasn't visited. That slot is not negotiable.
4. **No topic filter.** The family chose this. YouTube search runs with `safeSearch: none`. YouTube itself won't play age-restricted videos in an app.
5. **He is told what the family can see.** The Questions screen says so whenever sync is on. Never sync something new without updating that sentence.
6. **He is 14, not 6.** Never water down an answer, a topic or the writing.

## Map

| Path | What it is |
| --- | --- |
| `app/src/main/assets/data.js` | Collections, starter questions, channels, title clues, starter videos. Most changes happen here. |
| `app/src/main/assets/text.js` | Every word on screen, `ta` and `en` side by side |
| `app/src/main/assets/house.js` | Draws the houses, kolam, auto, palm and sky as SVG |
| `app/src/main/assets/rec.js` | Recommendations. Pure functions, no DOM |
| `app/src/main/assets/app.js` | Screens, navigation, player, ask flow, search, sync |
| `app/src/main/assets/app.css` | All styling and motion |
| `app/src/main/java/.../MainActivity.java` | Thin shell: copies the video picture, voice input, share-in, buzz |
| `server/handler.py` | The whole server: one Lambda, standard library and boto3 only |
| `server/family.html`, `download.html` | The family page and the app download page |
| `infra/*.tf` | Terraform for AWS |
| `tests/` | `test_server.py` and `test_rec.js` |

## Commands

```sh
node --test tests/test_rec.js        # recommendations and starter data
pytest tests                         # server (pip install pytest boto3 "moto[dynamodb,ssm]")
./build.sh                           # APK into release/ (Ubuntu; packages listed inside)
./deploy.sh                          # create or update AWS. Safe to run again
./deploy.sh keys                     # replace the YouTube and Cloudflare keys
./destroy.sh                         # remove everything from AWS
```

After changing anything in `app/`: bump `versionCode` in `app/build.gradle` and `build.sh`, run `./build.sh`, then `./deploy.sh` so the download page serves the new file. A change to `CHANNELS` only needs `./deploy.sh`.

## How it fits

- The app works in two ways. **Connected:** `cfg.server` and `cfg.code` are set, and YouTube and AI calls go through Lambda. **Direct:** keys are typed on the phone. Both end in `yt()` and `chat()` in `app.js`, so features never need to know which one is on.
- With neither, the app still works from `STARTER`. Keep that true.
- The setup code is `yaadhum:` + base64url of `{"u": address, "c": family code}`. `deploy.sh` makes it, `connect()` reads it.
- Lambda reads `CHANNELS` out of `data.js` with a regular expression. Keep each entry as `['handle','ta','field']` with single quotes and no spaces.
- Every night at 3:17 the scheduler calls Lambda with `{"job":"refresh"}` to collect new videos.
- DynamoDB is one table, key `pk`: `library`, `state`, `yt#<hash>` (cache), `ai#<date>` (daily counter), `terraform` (Terraform's own state, so it can be deployed from any computer). Text is zlib-compressed because one item holds at most 400 KB.

## Things that will bite you

- **YouTube player:** the page must load from `https://com.yaadhum.app/` so YouTube receives a Referer. Loading from `file://` gives error 153.
- **Copying the picture:** `PixelCopy` needs the WebView on a hardware layer (`setLayerType`). Copy before pausing, or YouTube's pause screen covers the picture. The picture is never written to storage, because YouTube's API policy bans keeping copies.
- **The phone bridge** is a private `WebMessagePort`, not `addJavascriptInterface`, so the YouTube frame can't call it. Keep it that way.
- **`build.sh` compiles against Android 23** plus the stub in `stubs/`. Newer APIs need a stub or reflection, and no Java lambdas (`dx` can't turn them into working code).
- **Missing thumbnails** come back as a tiny grey picture, not an error. The `load` listener in `app.js` checks the width.
- **Function URLs need two permissions** (`InvokeFunctionUrl` and `InvokeFunction`) since October 2025. Both are in `main.tf`.
- **Gemini's API is not an option.** Its terms rule out apps that under-18s are likely to use.
- **`yaadhum.keystore`** signs every build. Lose it and the installed app can't be updated, only replaced.

## Secrets

The YouTube key, the Cloudflare token and the family code live only in SSM Parameter Store under `/yaadhum/`. Never put them in code, Terraform variables, logs or commits.

## Style

- Plain JavaScript, CSS and Java. No frameworks and no build step for the web part.
- Tamil is spoken-style and warm, with common technical words left in English letters. Read it aloud before keeping it.
- Buttons say what happens. Errors say what went wrong and what to do.
- Motion answers a tap or marks something he earned. Everything respects `prefers-reduced-motion`.

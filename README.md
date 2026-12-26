# Pin Person

<p align="center"><a href="https://pinperson.com"><img src="docs/home.jpg" alt="Pin Person home page with its New Year theme"></a></p>

<p align="center"><b>One face, one map. Where were they born?</b></p>

<p align="center"><a href="https://pinperson.com">Play</a> · <a href="#game-modes">Game modes</a> · <a href="#built-with">Built with</a> · <a href="#keeping-the-game-fair">Fair play</a> · <a href="#run-it">Run it</a></p>

A map guessing party game: where was this person born, which language is this, and which country does that sound come from?

This is the code of the web app, the mobile app and the server. The live game uses about 1,350 people. This repository has a sample of 60, plus shorter lists of recordings, melodies and videos, so it does not give the answers away.

## Game modes

- **Solo and daily:** see a face and pin the birthplace. Everyone gets the same daily questions.
- **Duel:** real-time 1v1. When nobody is free, you play against a bot or a recorded run.
- **Party:** a room for a group of friends.
- **Survival:** three lives, a new person every round.
- **Who:** a birthplace is on the map, pick the right face out of four.
- **Language, melody and viral:** listen or watch, then pin the country.

## Built with

| Part | Tools |
|---|---|
| `web` | React, TypeScript, Vite, MapLibre |
| `mobile` | Flutter |
| `server` | Node.js, Express, Socket.IO, PostgreSQL or a local JSON file |

## Keeping the game fair

- The server draws the questions, runs the timers and works out every score. The client only sends guesses.
- Only the first guess in a round counts.
- In modes that hide the name, faces and recordings are served behind encrypted one-off tokens, so the address says nothing about the answer.
- Player identities are signed with HMAC, and requests are rate limited.

## Run it

You need Node.js 22 or newer. Start the server (port 3001):

```bash
cd server
npm install
npm run dev
```

Then, in a second terminal, start the web app (port 5173):

```bash
cd web
npm install
npm run dev
```

No database is needed: without `DATABASE_URL` the server keeps its data in a local file. All settings are listed in `server/.env.example`.

The map file is not in the repository. Make one from a [Protomaps build](https://maps.protomaps.com/builds/) with `web/scripts/fetch-map.mjs` and put it in `web/map-data/`. The file name is in `web/src/lib/maps.ts`.

## Tests

```bash
cd server
npm test
```

They cover scoring, matchmaking, rooms, each game mode and attempts to cheat, using an embedded PostgreSQL.

## Credits

Photos, recordings and data are listed in [CREDITS.md](CREDITS.md) with their authors and licenses. The code has no open-source license, so please ask before reusing it.

# shoot_game_server
nodejs server for shoot_game.

## 🚀 Demo
https://shootgame.kimhwan.com/

## Run locally

```bash
# the server requires ../shoot_game/map_*.js, so clone the client next to this repo first
npm install
npm start          # ws://localhost:8080
npm test           # protocol smoke test (server must be running)
```

## Deployment

Pushing to `master` of this repo or of `shoot_game` triggers the Jenkins job `shoot-game`
(build.kimhwan.com): it runs the smoke test inside `docker build`, pushes `akon47/shoot-game-server`
and `akon47/shoot-game-web`, then deploys both with `deploy/compose.yaml` on the shoot-game VM
(10.10.10.221). The gateway proxies `shootgame.kimhwan.com` → web:80 and `ws.shootgame.kimhwan.com` → server:8080.
Chat history (`datas/`) persists in `/srv/shoot-game/data` on the VM.

Build images by hand from the directory that contains both checkouts:

```bash
docker build -f shoot_game_server/Dockerfile --target runtime -t akon47/shoot-game-server:dev .
docker build -t akon47/shoot-game-web:dev shoot_game
```

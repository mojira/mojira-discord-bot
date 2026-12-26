# Contributing
Contributions are very welcome! To work on the bot or run your own instance, you need [Git](https://git-scm.com/), [Node.js](https://nodejs.org) 24 or newer with npm, and a bot application on the [Discord Developer Portal](https://discord.com/developers/applications) with the Message Content intent turned on. Clone the repository and install its dependencies:

```
git clone https://github.com/mojira/mojira-discord-bot.git
cd mojira-discord-bot
npm install
```

<br>

**Configuration:** `config/default.yml` holds the official bot's settings and documents every option. Put your credentials and own settings in `local.yml` as shown in `local.template.yml`, or override settings per instance with a deployment file like `beta.yml`.

**Running:** `NODE_ENV=<deployment> npm run bot` builds and starts the bot, with `<deployment>` like `beta`, or empty for the official settings. `./scripts/start.sh <deployment>` runs it in a detached screen instead, and `stop.sh` and `restart.sh` work the same way.

**Pull requests:** Check your code with `npm run lint` before opening one, and let `npm run lintfix` fix what it can.

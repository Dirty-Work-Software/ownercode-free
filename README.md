# Ownercode Free

By Dirty Work Software. https://ownercode.dev

A plugin for **Claude Code** that organizes any project. One command writes the rules your agent follows, a `docs/` folder, and a task list it works from one task at a time. Claude Code's own auto mode stops most mistakes you cannot undo; Ownercode adds a guard that stops your live database or live site from being wiped.

Ownercode Free organizes the project. **Ownercode Pro** builds the business app too, from a plan to a live site: https://ownercode.dev

## Install

Pick Free at https://ownercode.dev. We email you your own install link and the steps. Free and Pro are one plugin, `ownercode`: everyone installs it from their own link.

**Claude app.** Settings, Plugins, Add, Add marketplace, Add from a repository. Paste your link, click the row that starts with Use, then Sync. Next to Ownercode, click Add to this computer, then Continue in the box that opens. To check it worked: in Plugins, click Show all next to Your plugins; Ownercode is under Other plugins, marked Installed locally.

**Claude Code in a terminal.**

```
/plugin marketplace add YOUR_INSTALL_LINK
/plugin install ownercode@ownercode
```

## Use

Open your project folder and send `/ownercode:start`. It writes the files, shows you the list, and asks what you want done first. After that, start each session with `/ownercode:tasks next`.

Moving to Pro later? Buy Pro with the same email. Your link then brings Pro: open Plugins in the Claude app and update Ownercode. Nothing to remove, nothing new to add. Pro takes over the files Free wrote and keeps every change you made.

## License

PolyForm Shield 1.0.0: use it for anything, run your business on it and share it, but do not sell a rival kit. The files it writes into your project are yours, with no conditions. See [LICENSE](LICENSE).

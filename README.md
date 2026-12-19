# Warren Notes
App by [Warren Woodhouse](https://warrenwoodhouse.github.io/).

A safe and secure notetaking Progressive Web Application that stores private notes encrypted on the current device and features offline functionality and a Private GitHub Backup Extension. Personal login details are never collected nor disclosed and are secure through the built-in AES-256 Encryption Protocols.

If you love what you see and would like to support me and my creations, please subscribe to my YouTube channel by [CLICKING HERE](https://youtube.com/user/warrenwoodhouse).

Check out my other apps, projects and creations on my GitHub portfolio page by [CLICKING HERE](https://warrenwoodhouse.github.io/#creations).

# Policies
## Terms & Conditions
[CLICK HERE](https://warrenwoodhouse.blogspot.com/terms) to read the Terms & Conditions of all my creations, apps and websites.

## Privacy Policy
[CLICK HERE](https://warrenwoodhouse.blogspot.com/privacy) to read the Privacy Policy.

## Community Guidelines
[CLICK HERE](https://warrenwoodhouse.blogspot.com/guidelines) to read the Community Guidelines that govern the comments, sharing rights and forum rules.

# Updates
[CLICK HERE](https://github.com/warrenwoodhouse/forums/labels/warrennotes) to see Updates, Hot Fixes, Patch Notes and the Roadmap.

# Blog
See how far this app came and how it developed into what you see before you. [CLICK HERE](https://warrenwoodhouse.blogspot.com/apps/notes/blog) to read the development blog and learn more about the project. If you’re still interested in reading, check out my publicly available personal notes on my notes blog by [CLICKING HERE](https://warrenwoodhouse.blogspot.com/notes).

# Installation Instructions
Visit [Warren Notes](https://warrenwoodhouse.github.io/notes) and select “**Add to Home Screen**” in the app banner. If your browser does not support the install prompt, use its menu; on iPhone or iPad, use Safari’s “**Share → Add to Home Screen**”. The Share icon is located in the “***three dots menu***” and in there you’ll find a Square icon with an arrow pointing up, this is the Share icon.

## Offline Use
After the first successful online visit, the app shell and resources are cached for offline use, including when opened from the Home Screen. Note bodies are encrypted in that browser’s local storage; titles and categories remain local metadata. Offline edits stay on that device until you export a backup. Use **Share** in the note editor to send note text to Apple Notes through the device share sheet or download a Markdown file on browsers without Web Share. Keep a backup if you use multiple devices or clear browser data.

## Private GitHub Backup Extension
## NPX Installation Instructions
GitHub backup uses a Cloudflare Worker and a GitHub App. Before connecting, create a **private** repository named `warrennotes` in your GitHub account. The app does not create repositories or change their visibility. It only requests access to that repository with Contents read/write permission; the Worker checks that it is private before every upload and refuses to upload if it is public. Do not select any other repositories when installing the GitHub App.

1. Create a GitHub App with “**Contents: read and write**” permission, set its Setup URL to `https://<worker-name>.<account>.workers.dev/auth/callback`, allow installation on user accounts and generate a private key. The app does not need a webhook.
2. Create a Cloudflare KV namespace. Put its ID in `wrangler.toml`, then set `APP_ID` and `APP_SLUG` there. Set the private key as a Worker secret with `npx wrangler secret put APP_PRIVATE_KEY`.
3. Deploy the Worker from this repository with `npx wrangler deploy`. Set `GITHUB_SYNC_API` in `index.html` to the deployed Worker URL and publish the site.
4. Select only your private `warrennotes` repository when prompted to install the GitHub App.

After connection, saving a note uploads a snapshot of the whole vault. The snapshot, including titles and categories, is encrypted with the vault passcode before leaving the device; the Worker never receives the passcode or plaintext notes. The latest snapshot is stored at `warren-notes-backup.json` in the private repository, with previous versions available in Git history. To restore, download that JSON file from the repository and import it while the app is unlocked with the same passcode. Sync is one-way (device to GitHub); offline edits upload when the app is open and unlocked again online. A browser session is kept only in session storage; reconnect after opening a new browser session. If the repository is made public, uploads stop but the repository owner can still change its visibility in GitHub.

# Security
This PWA app has built-in encryption technology using AES-256 security encryption, this level of encryption is the safest by any standard. Your notes and data are never processed nor collected.

# Support
[CLICK HERE](https://github.com/warrenwoodhouse/forums/labels/warrennotes) to join our Community and discuss how you could improve the app, create Bug Reports, file Security Issues and more.

# Copyright
App Code and Design &copy;2026-present [Warren Woodhouse](https://warrenwoodhouse.blogspot.com/).

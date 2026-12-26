[![Issues](https://img.shields.io/github/issues/mojira/mojira-discord-bot)](https://github.com/mojira/mojira-discord-bot/issues)
[![License](https://img.shields.io/github/license/mojira/mojira-discord-bot)](https://github.com/mojira/mojira-discord-bot/blob/master/LICENSE.md)

# <img src="assets/mojirabot-logo-round.png" alt="" width="40" align="absmiddle"> MojiraBot
MojiraBot previews issues from the Minecraft bug tracker on the Mojira Discord server and runs its feeds, requests and ModMail. Feel free to open an [issue](https://github.com/mojira/mojira-discord-bot/issues) for bug reports and suggestions relating to the bot.

<br>

<dl>
<dt>Issue previews</dt>
<dd>Mentioning issue IDs like <code>MC-4</code> in a message, or using <code>/issue</code>, shows a preview with the issue's status, creation date, reporter and votes. Several issues are listed compactly with a link to all of them. Prefixing an ID with <code>!</code> skips its preview, and 🗑️ deletes a preview again.<br><img width="700" alt="Compact and single issue previews" src="https://github.com/user-attachments/assets/8f8cc60f-1d93-4ee6-be7b-058780786b00" /></dd>
<dt>Release posts</dt>
<dd>New Java and Bedrock releases are posted with the changelog's banner, its first paragraph, slicedlime's video and links to the changelog and wiki, in a color picked from the banner.<br><img width="700" alt="Java and Bedrock release posts" src="https://github.com/user-attachments/assets/90aceec8-92de-4f7f-88d5-bebfde0aebe7" /></dd>
<dt>Search</dt>
<dd><code>/search</code> finds issues by summary and description, newest first, with a link to all results on the bug tracker.<br><img width="420" alt="Search results" src="https://github.com/user-attachments/assets/8d0ef09b-f384-4fef-9e31-4d76f524d89f" /></dd>
<dt>Filter feeds</dt>
<dd>Filter feeds post issues matching a Jira filter, like newly triaged or fixed issues. Issues found shortly after a post are edited into it, and posts in announcement channels are published once they're complete.<br><img width="560" alt="Triage and fix feed posts" src="https://github.com/user-attachments/assets/148fa742-e593-4aec-a465-46a631be6069" /></dd>
<dt>ModMail</dt>
<dd>Users can message the bot directly to reach the moderators. Each conversation gets its own thread, replies go back to the user, and users writing after a conversation was closed can follow up on it or start a new one. Supporting attachments, edits, custom emojis and more.</dd>
<dt>Version feeds</dt>
<dd>Version feeds post when versions are created, released, renamed, archived or unarchived, with their fixed and affected issue counts. Re-archiving a version after adding fixes becomes a single post saying how many issues were fixed.<br><img width="400" alt="Version feed post of a re-archived version" src="https://github.com/user-attachments/assets/8b2f5ea7-f326-4125-b28a-675ce7665fff" /></dd>
<dt>Requests</dt>
<dd>Users can post requests about issues in request channels, which the bot passes on to volunteers. Once a request is handled, its result shows right on the user's message. Invalid requests are rejected with a notice to the user.</dd>
</dl>
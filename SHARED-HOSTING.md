# Tavern Table on ordinary web hosting

Run your own table on the cheap web hosting many people already have (cPanel,
"PHP hosting", Apache or LiteSpeed). No VPS, no terminal, no program to keep running.
Everyone signs in with their own name and password, and the first account is yours:
the table owner and DM.

What you need: hosting with **PHP 7.4 or newer** (8.x is best) and the **pdo_sqlite**
extension. Almost every host has both.

## 1. Upload the files

1. Get the `dist-php` folder from this repository (green **Code** button →
   **Download ZIP**, then unzip; the folder is inside).
2. In cPanel open **File Manager** and go to `public_html` (or a folder inside it,
   for example `public_html/table`, if the site is for other things too).
3. Upload everything inside `dist-php`: `index.html`, `api.php`, `.htaccess`,
   `config.sample.php`, `sw.js`, `manifest.webmanifest` and the `app`, `data` and
   `vendor` folders. The easiest way is to
   zip the folder's contents on your computer, upload the zip, then right-click it →
   **Extract**.
4. `.htaccess` starts with a dot, so it may be hidden: in File Manager, **Settings** →
   tick **Show Hidden Files** and check it's there.

## 2. Check PHP

In cPanel open **Select PHP Version** (or **MultiPHP Manager**):

- pick **8.1 or newer** (7.4 works too);
- under **Extensions**, make sure **pdo_sqlite** is ticked (also good: **sodium**,
  **intl**, **mbstring**, and **curl**, with which the table can look for sounds on a web page).

## 3. Turn on HTTPS

In cPanel open **SSL/TLS Status** (or **Let's Encrypt**) and get a free certificate
for your domain. Then always use the `https://` address. Passwords travel safely and
sign-in cookies are marked secure. The app for phones needs it too.

## 4. Settings (optional, but read this)

The defaults work without any settings. To change them, copy `config.sample.php` to
`config.php` (right-click → **Copy**), then **Edit** it:

- **`invite_code`**: strongly recommended. Until you've made your account, anyone who
  finds the address could make the first account and own the table. Put a code here,
  for example `'invite_code' => 'owlbear-42',`, and only people who know it can make
  accounts. Give the code to your friends with the link.
- **`data_dir`**: where the table is saved. The default is a `tt-data` folder next to
  `api.php`, which is locked by its own `.htaccess`. If your host lets you, a folder
  outside `public_html` is even safer, for example `'/home/YOURUSER/tavern-data'`.

## 5. Open it and make your account

Open your address (for example `https://example.com/table/`). You'll see the sign-in
screen: choose **Create account**. **The first account becomes the table owner and a
DM.** Then send your friends the address (and the invite code); they make their own
accounts and join as players.

If the page says the server "needs attention", read the message: usually pdo_sqlite
isn't ticked (step 2) or the data folder can't be written. Then create a folder named
`tt-data` next to `api.php` in File Manager and set its permissions to **755** (right-click →
**Change Permissions**).

As owner you can, in **People and settings**:

- make other people DMs, or players again;
- reset someone's password if they forget it;
- download and restore backups.

## Campaigns

Tap the campaign's name at the top left. There everyone sees their campaigns and can open one,
join a friend's, or start their own (up to 10 each). **Each campaign has its own DM:** whoever
starts it is the DM there, and only there, and can make other people DMs of it on the campaign's
page. That page also has the **invite link**: a friend who opens it makes an account and lands in
that campaign. The owner can change or delete any campaign. A deleted campaign is gone for good,
so download a backup first.

## On a phone

Friends can put the table on their home screen: **People and settings → Put it on your
phone**. It opens like any other app, starts faster, and shows their heroes without
internet too, to read and to roll dice. What a phone keeps for that is only what that
person may see, and signing out removes it.

## Backups

**People and settings → Download backup** saves one file with everything: campaigns,
maps, heroes, homebrew, the dice log. Do it now and then, and before big changes.
**Restore backup** writes a backup file back in (large backups are sent in parts, so
upload limits on cheap hosting don't get in the way).

The whole table also lives in one file in the data folder (`table-….sqlite`). Your
host's own backups (cPanel → **Backup**) include it. Passwords are stored only as
secure hashes, in that file, never in the backup download.

## Moving your table here

**From the GitHub link (hosting in your browser) or a solo table:** on the old device
open **People and settings → Download backup**. On the new site, sign in as owner and
use **Restore backup** with that file. Everyone then makes an account on the new site.

**From `server.js` (your own computer or VPS):**

- *With accounts (`--accounts`)*: before anyone makes an account on the new site, stop
  the old server, create the `tt-data` folder next to `api.php`, and upload your old
  `table-data` folder into it (so you have `tt-data/table-data/table.json`). Then open
  the site: everything moves in, including everyone's accounts and passwords, and the
  folder is marked as imported. Old passwords need the PHP **sodium** extension (tick it
  in step 2). If your host has no sodium, use the backup way below instead, and everyone
  makes a new account.
- *With a table password*: sign in on the old server, **Download backup**, then on the
  new site **Restore backup**.

## Good to know

- The page asks the server for news about once a second (a little less often when it's
  quiet, and rarely in a background tab). That keeps it within what shared hosting
  allows. Token moves and dice show up for others within about a second. When nothing
  has changed the answer is a few bytes.
- `.htaccess` turns on compression and lets browsers keep the rules data, PeerJS and
  map pictures, so a second visit loads in a fraction of the time. Upload `.htaccess`
  too (it's a hidden file).
- If your hosting doesn't use `.htaccess` rewrites, nothing to do: the page notices and
  talks to `api.php` directly.
- Prefer one shared table password instead of accounts? In `config.php` set
  `'accounts' => false, 'password' => 'YOUR PASSWORD',`. Accounts are better: they
  stop players moving monsters or editing other people's heroes.
- Up to 40 open pages at once, across all campaigns.
- Music: YouTube and other links take no space on your hosting. Your own sound files do: up to
  40 MB each, 200 MB per campaign. They go up in small pieces, so upload limits don't matter.
- Updating to a new version: upload everything inside the new `dist-php` over the old
  files. Your `config.php` and `tt-data` aren't in it, so they stay as they are. Phones
  and computers that have the page notice the new version by themselves.

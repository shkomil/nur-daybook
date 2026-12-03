# Nur — My Daybook

A personal, installable web app (PWA) in a mushaf-page style that brings prayer, adhkar, tasks, money, goals, reading, videos and notes together.

## Where your data lives
1. **On each device** (IndexedDB inside the browser/app). Works fully offline.
2. **Your own free Supabase database** (optional). Encrypted on the device with your passphrase before upload (AES-256-GCM, key from PBKDF2). Supabase only ever sees scrambled data.
3. **Backup files**: Settings → Download backup. In Chrome/Edge on a laptop you can also choose one file that Nur updates automatically after every change.

## Put it online (free) — needed to install it on the phone
An installable app has to be served over https. Any free static host works:
- **GitHub Pages:** create a repository, upload all files in this folder, then Settings → Pages → Deploy from branch → `main` / root.
- **Netlify** or **Cloudflare Pages:** drag and drop this folder.

Only the app's code is published. Your data never goes to the host.

Then open the address on your phone and laptop:
- Android / laptop Chrome or Edge: menu → **Install app**.
- iPhone Safari: Share → **Add to Home Screen**.

## Turn on sync (5 minutes)
1. supabase.com → sign up → **New project**.
2. **SQL Editor** → paste the SQL from Nur's Settings (or below) → Run.
3. **Project Settings → API**: copy the Project URL and the anon public key into Nur → Settings.
4. Create an account in Nur (email + password), confirm the email, sign in.
5. Choose a passphrase (10+ characters). **Write it down. If it is lost, the synced copy cannot be read.**
6. On the other device: same URL, key, email, password and passphrase.

```sql
create table if not exists public.hub (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  section text not null,
  payload text not null,
  updated bigint not null,
  primary key (user_id, section)
);
alter table public.hub enable row level security;
create policy "own rows only" on public.hub
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
```

## Try it on a computer without hosting
In this folder run `python3 -m http.server 8080` and open http://localhost:8080.

## Updating the app
Change files, then raise `VERSION` in `sw.js` so installed copies pick up the new version.

## Files
All files sit in one folder: index.html, app.css, app.js, content.js (ayat, hadith, 99 Names, adhkar), sw.js and manifest.webmanifest (offline + install), icons and fonts.

# QR Print Station (cloud version): laptop OFF, printer on the 3rd floor

```
Phone ─▶ yourname.vercel.app (website) ─▶ Supabase (files + job queue)
                                                  ▲
                      3rd floor: small agent PC/Pi ┘ polls for jobs ─▶ Canon G3730 (Wi-Fi/USB)
```

- The QR code never changes (permanent Vercel address).
- Your laptop is not needed at all.
- On the 3rd floor you need the printer **plus one small always-on computer** (the "agent"). A Raspberry Pi 4 / Zero 2 W is the cheapest option (about ₹2,000-4,000); an old PC or laptop also works. The Canon G3730 cannot fetch jobs from the internet by itself.
- The agent only makes outgoing connections, so no tunnel, no router settings.

Folders: `api/` + `public/` = website (Vercel). `agent/` = runs next to the printer. `supabase/schema.sql` = database.

---

## Part 1: Supabase (free database + file storage)

1. Sign up at https://supabase.com and click **New project** (any name, pick a region near India, e.g. Mumbai).
2. Open **SQL Editor → New query**, paste everything from `supabase/schema.sql`, click **Run**.
3. Open **Project Settings → API** and copy three things:
   - **Project URL**
   - **anon public** key
   - **service_role** key (secret, never put it in the website's public files)

## Part 2: Deploy the website on Vercel (free)

1. Put this project on GitHub: create a new repo and upload everything **except** the `agent/` folder's `node_modules` (and never any real `.env`).
2. Sign up at https://vercel.com, click **Add New → Project**, import the repo, and keep the defaults.
3. Before deploying, open **Environment Variables** and add:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_KEY`
   - `ACCESS_CODE` (optional PIN)
4. Click **Deploy**. You get `https://yourproject.vercel.app`.
5. Open `https://yourproject.vercel.app/qr.html`, then click **Print this QR**. Stick it on the ground floor. This QR is permanent.

(If you prefer the command line: `npm i -g vercel`, then `vercel` in this folder.)

## Part 3: The agent on the 3rd floor

### Option A: Raspberry Pi (recommended)

1. Flash **Raspberry Pi OS Lite** (use Raspberry Pi Imager; set Wi-Fi and SSH there). Plug the Pi into a socket on the same power strip as the printer.
2. Install the tools:
   ```bash
   sudo apt update
   sudo apt install -y cups libreoffice-writer libreoffice-calc libreoffice-impress
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt install -y nodejs
   sudo usermod -aG lpadmin $USER
   ```
   (LibreOffice is optional, only for Word/Excel/PowerPoint. Skip it if you only print PDFs and images.)
3. Add the Canon in CUPS. The G3730 supports AirPrint/Mopria, so driverless works:
   ```bash
   lpinfo -v                       # find the printer's ipp:// or dnssd:// address
   sudo lpadmin -p Canon_G3730 -E -v "ipp://PRINTER-IP/ipp/print" -m everywhere
   lpstat -e                       # should list Canon_G3730
   lp -d Canon_G3730 /usr/share/cups/data/testprint     # test page
   ```
   (Find the printer's IP on its network settings page or in your router. Give it a fixed IP in the router.)
4. Copy the `agent/` folder to the Pi (e.g. with `scp` or a USB stick), then:
   ```bash
   cd agent
   npm install
   cp .env.example .env
   nano .env        # fill SUPABASE_URL, SUPABASE_SERVICE_KEY, PRINTER_NAME=Canon_G3730
   npm start
   ```
5. You should see `Agent started` and a printer list. Now scan the QR with a phone and print something.
6. **Start automatically on boot:**
   ```bash
   sudo nano /etc/systemd/system/qrprint.service
   ```
   Paste (change the user/path if needed):
   ```ini
   [Unit]
   Description=QR print agent
   After=network-online.target cups.service
   Wants=network-online.target

   [Service]
   WorkingDirectory=/home/pi/agent
   ExecStart=/usr/bin/node agent.js
   Restart=always
   User=pi

   [Install]
   WantedBy=multi-user.target
   ```
   Then:
   ```bash
   sudo systemctl enable --now qrprint
   journalctl -u qrprint -f      # live log
   ```

### Option B: Old Windows PC/laptop

```powershell
cd agent
npm install
copy .env.example .env     # then edit .env: PRINTER_NAME = exact name from `npm run printers`
npm start
```
To auto-start: `npm i -g pm2`, `pm2 start agent.js --name qrprint`, `pm2 save`, then add `pm2-startup` (or put a shortcut to a `.bat` that runs `node agent.js` in the Startup folder). Turn off sleep in Windows power settings.

---

## How a print works

1. Phone opens the site, picks Photo or Document, uploads (straight to Supabase Storage).
2. Chooses copies, colour or black & white, paper size → **Print** → mock payment popup (₹0.00, loader, success tick).
3. The site queues a job in the database. The agent picks it up within ~3 seconds, converts the file to a PDF, prints it, deletes the file, and marks the job done.
4. The phone shows "Printed". If the agent is offline, the page warns the customer and the print starts once the agent is back.

## Mock payment

`api/pay.js` always records ₹0.00 as paid; the popup is just UI. The print step still requires a valid, unused payment. To charge real money later, replace only `api/pay.js` (for India, Razorpay).

## Safety

- Set `ACCESS_CODE` so strangers can't waste ink; `DAILY_JOB_LIMIT` caps prints per day.
- The service key lives only in Vercel's settings and the agent's `.env`. Tables are locked with row level security; the public site can only upload with one-time tokens.
- Files are deleted right after printing; old jobs are removed after 3 days.

## Troubleshooting

| Problem | Fix |
|---|---|
| Page says printer looks offline | Agent isn't running or has no internet. Check `journalctl -u qrprint -f`. |
| Upload fails | Check the `uploads` bucket exists (re-run `schema.sql`) and the env vars on Vercel, then redeploy. |
| "Wrong or missing access code" | Type the same PIN as `ACCESS_CODE` in Vercel. |
| Prints but wrong photo size | Run `lpoptions -p Canon_G3730 -l` and set `MEDIA_4X6` / `MEDIA_5X7` in `agent/.env` to the names shown. |
| Word files fail | Install LibreOffice on the agent device, or upload a PDF. |
| Job stays "Waiting" | Agent offline or printer paused/out of paper; check CUPS with `lpstat -t`. |



this is how this project is run locally
cd agent 
npm run printers

# Aletsch Ski Weather Bot

A lightweight, serverless Google Chat bot that posts live **Aletsch Arena** ski weather reports and **4 live webcam snapshots** to a Google Chat Space automatically using **Google Apps Script** (free, 24/7 in Google's cloud).

## Features
- **Scheduled daily reports (`Europe/Zurich`)**: `00:00`, `08:50`, and `14:00`.
- **Automatic weather-change alerts** during ski hours (`08:00–16:59`) whenever the condition category changes (e.g., *Sunny* ↔ *Partly Cloudy* ↔ *Cloudy* ↔ *Foggy / Misty* ↔ *Snowing* ↔ *Raining*).
- **Live weather at 2,200 m** from [Open-Meteo](https://open-meteo.com/): temperature, feels-like, wind speed & gusts, cloud cover, snowfall forecast, precipitation probability, and a quick **Ski Verdict**.
- **4 live webcams embedded directly inside the Google Chat card**:
  1. **Riederalp Moosfluh (Piste)** — `https://wtvpict.feratel.com/picture/37/4182.jpeg`
  2. **Aletsch Arena / Bettmeralp (Lifts & Piste)** — `https://wtvpict.feratel.com/picture/37/4120.jpeg`
  3. **Bettmerhorn - Aletschgletscher** — `https://webcam.aletscharena.ch/live/cam2.jpg`
  4. **Fiescheralp Kuhboden** — `https://storage4.roundshot.com/6254422fe3dd40.86427597/fiesch-eggishorn-1920-1080.jpg`

## Setup (Google Apps Script — 24/7 Cloud)
1. In your Google Chat Space (requires Owner/Manager permission on Google Workspace), open **Apps & integrations → Add webhooks**, create a webhook (e.g., `Aletsch Ski Bot`), and copy its URL.
2. Go to [script.google.com](https://script.google.com/) and create a **New project**.
3. Copy the contents of [`Code.gs`](./Code.gs) into the editor and save.
4. Open **Project Settings → Script Properties → Add script property**:
   - Property: `WEBHOOK_URL`
   - Value: *(your Google Chat incoming webhook URL)*
5. Set the project **Time zone** to `Europe/Zurich`.
6. Open **Triggers → Add Trigger**:
   - Function: `checkAndSendAletschReport`
   - Event source: `Time-driven`
   - Interval: `Every 10 minutes`
7. Click **Save** and approve the OAuth prompt.

## Optional: Local Windows PowerShell Script
[`send_aletsch_report.ps1`](./send_aletsch_report.ps1) provides the same report from Windows PowerShell. Create a local `webhook.url` file next to the script (already listed in `.gitignore`) containing your webhook URL, then run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\send_aletsch_report.ps1 -Mode Force
```

## Security
- **No secrets are stored in this repository.** The Google Chat webhook URL must be stored in Google Apps Script **Script Properties** (`WEBHOOK_URL`) or a gitignored local `webhook.url` file.
- Google Chat incoming webhooks are **send-only** — they can post cards to the target Space but cannot read emails, chats, or account data.

const REGIONS = [
  { key: 'moosfluh', name: 'Moosfluh', lat: 46.395, lon: 8.037, elev: 2333, camUrl: 'https://wtvpict.feratel.com/picture/37/4182.jpeg', pageUrl: 'https://www.aletscharena.ch/webcam/webcam-moosfluh-aletschgletscher' },
  { key: 'bettmeralp', name: 'Bettmeralp', lat: 46.389, lon: 8.065, elev: 1950, camUrl: 'https://wtvpict.feratel.com/picture/37/4120.jpeg', pageUrl: 'https://www.aletscharena.ch/webcam/webcam-bergstation-wurzenbord' },
  { key: 'bettmerhorn', name: 'Bettmerhorn', lat: 46.404, lon: 8.079, elev: 2647, camUrl: 'https://webcam.aletscharena.ch/live/cam2.jpg', pageUrl: 'https://www.aletscharena.ch/webcam/webcam-bettmerhorn-aletschgletscher' },
  { key: 'fiescheralp', name: 'Fiescheralp', lat: 46.418, lon: 8.109, elev: 2212, camUrl: 'https://storage4.roundshot.com/6254422fe3dd40.86427597/fiesch-eggishorn-1920-1080.jpg', pageUrl: 'https://www.aletscharena.ch/webcam/webcam-fiescheralp-kuhboden' }
];

function buildWeatherUrl_() {
  const lats = REGIONS.map(r => r.lat).join(',');
  const lons = REGIONS.map(r => r.lon).join(',');
  const elevs = REGIONS.map(r => r.elev).join(',');
  return (
    `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&elevation=${elevs}` +
    '&models=meteoswiss_icon_seamless' +
    '&current=temperature_2m,apparent_temperature,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,freezing_level_height' +
    '&daily=snowfall_sum,precipitation_probability_max&timezone=Europe%2FZurich&forecast_days=1'
  );
}

function getCategory_(code, clouds) {
  const map = {
    0: 'Sunny', 1: 'Sunny', 2: 'Partly Cloudy', 3: 'Cloudy',
    45: 'Foggy', 48: 'Foggy',
    51: 'Rain', 53: 'Rain', 55: 'Rain', 61: 'Rain', 63: 'Rain', 65: 'Rain', 80: 'Rain', 81: 'Rain', 82: 'Rain',
    71: 'Snow', 73: 'Snow', 75: 'Snow', 77: 'Snow', 85: 'Snow', 86: 'Snow',
    95: 'Storm'
  };
  if (map[code]) return map[code];
  return clouds >= 80 ? 'Cloudy' : clouds >= 35 ? 'Partly Cloudy' : 'Sunny';
}

function windBand_(gust) {
  return gust >= 65 ? 2 : gust >= 45 ? 1 : 0;
}

function computeChanges_(prevRegions, currentRegions) {
  const lines = [];
  if (!prevRegions) return lines;
  for (const r of currentRegions) {
    const prev = prevRegions[r.key];
    if (!prev) continue;
    if (prev.category && prev.category !== r.category) {
      lines.push(`• <b>${r.name}:</b> ${prev.category} → ${r.category}`);
    }
    if (windBand_(Number(prev.gust || 0)) !== windBand_(r.gust) && Math.abs(r.gust - Number(prev.gust || 0)) >= 8) {
      lines.push(`• <b>${r.name}:</b> Gusts ${Math.round(prev.gust)} → ${r.gust} km/h`);
    }
  }
  return lines;
}

/**
 * Reads the 4 live webcam JPEGs directly with Gemini Vision so BOTH the captions
 * AND the weather-change alerts match what is actually visible on the cameras.
 */
function analyzeWebcamsWithGemini_(ts) {
  const key = (PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '').trim();
  if (!key) return null;
  try {
    const parts = [{
      text:
        'Analyze these 4 ski webcam images from Aletsch Arena in order: ' +
        REGIONS.map((r, i) => `${i + 1}) ${r.key}`).join(', ') +
        '. Be brutally honest about fog/whiteout. If an image is mostly gray/whiteout with poor visibility, condition MUST be "Foggy". ' +
        'Return ONLY a valid JSON object keyed by moosfluh, bettmeralp, bettmerhorn, fiescheralp. ' +
        'Each value must be {"condition":"Sunny|Partly Cloudy|Cloudy|Foggy|Snow|Dark","note":"max 5 words describing what you ACTUALLY see"}.'
    }];
    for (const r of REGIONS) {
      const img = UrlFetchApp.fetch(`${r.camUrl}?t=${ts}`, { muteHttpExceptions: true });
      if (img.getResponseCode() !== 200) continue;
      parts.push({ text: `${r.key}:` });
      parts.push({ inline_data: { mime_type: 'image/jpeg', data: Utilities.base64Encode(img.getBlob().getBytes()) } });
    }
    const resp = UrlFetchApp.fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
        }),
        muteHttpExceptions: true
      }
    );
    if (resp.getResponseCode() !== 200) return null;
    const text = JSON.parse(resp.getContentText())?.candidates?.[0]?.content?.parts?.[0]?.text;
    return text ? JSON.parse(text) : null;
  } catch (e) {
    return null;
  }
}

function checkAndSendAletschReport() {
  sendReport_(false, 'WEBHOOK_URL', null);
}

function testWeatherChangeInTestChannel() {
  sendReport_(true, 'TEST_WEBHOOK_URL', {
    moosfluh: { category: 'Sunny', gust: 32 },
    fiescheralp: { category: 'Sunny', gust: 38 }
  });
}

function sendReport_(force, webhookPropName, overridePrevRegions) {
  const props = PropertiesService.getScriptProperties();
  const webhookUrl = (props.getProperty(webhookPropName) || '').trim();
  if (!webhookUrl.startsWith('https://chat.googleapis.com/')) {
    throw new Error(`Missing or invalid ${webhookPropName} in Script Properties.`);
  }

  const now = new Date();
  const tz = 'Europe/Zurich';
  const todayKey = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  const hour = Number(Utilities.formatDate(now, tz, 'H'));
  const minute = Number(Utilities.formatDate(now, tz, 'm'));
  const timeStr = Utilities.formatDate(now, tz, 'EEE HH:mm');

  const res = UrlFetchApp.fetch(buildWeatherUrl_(), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Weather API error: ' + res.getResponseCode());
  const weatherList = JSON.parse(res.getContentText());

  const prevDate = props.getProperty('STATE_DATE');
  const prevSlot = prevDate === todayKey ? props.getProperty('STATE_SLOT') : null;
  let prevRegions = overridePrevRegions;
  if (!prevRegions && prevDate === todayKey) {
    try { prevRegions = JSON.parse(props.getProperty('STATE_REGIONS') || 'null'); } catch (e) { prevRegions = null; }
  }

  const totalMin = hour * 60 + minute;
  // Active window: every 30 minutes from 08:30 to 16:00 Europe/Zurich (with small trigger-jitter buffer)
  const inWindow = totalMin >= 505 && totalMin <= 975; // 08:25 to 16:15
  let slotName = null;
  let isScheduledSlot = false;
  if (inWindow) {
    const slotTotal = Math.round(totalMin / 30) * 30;
    const clampedSlot = Math.max(510, Math.min(960, slotTotal)); // clamp to 08:30..16:00
    const sh = String(Math.floor(clampedSlot / 60)).padStart(2, '0');
    const sm = String(clampedSlot % 60).padStart(2, '0');
    slotName = `${sh}:${sm}`;
    isScheduledSlot = prevSlot !== slotName;
  }

  const ts = Math.floor(Date.now() / 1000);
  const vision = (force || isScheduledSlot) ? analyzeWebcamsWithGemini_(ts) : null;

  const data = REGIONS.map((r, i) => {
    const w = Array.isArray(weatherList) ? weatherList[i] : weatherList;
    const c = w.current;
    const d = w.daily;
    const v = vision && vision[r.key] ? vision[r.key] : null;
    return {
      ...r,
      category: (v && v.condition) ? v.condition : getCategory_(Number(c.weather_code), Number(c.cloud_cover)),
      note: (v && v.note) ? v.note : null,
      temp: Math.round(Number(c.temperature_2m) * 10) / 10,
      feels: Math.round(Number(c.apparent_temperature) * 10) / 10,
      gust: Math.round(Number(c.wind_gusts_10m)),
      freezingM: Math.round(Number(c.freezing_level_height)),
      snow: Math.round(Number(d.snowfall_sum[0]) * 10) / 10
    };
  });

  const changes = computeChanges_(prevRegions, data);
  if (!force && !isScheduledSlot) return;

  const isTest = webhookPropName === 'TEST_WEBHOOK_URL';
  const main = data[0];
  const maxGust = Math.max(...data.map(r => r.gust));

  const title = isTest
    ? 'Aletsch Arena (Preview)'
    : slotName
    ? `Aletsch Arena (${slotName})`
    : 'Aletsch Arena';

  const summaryWidgets = [
    {
      textParagraph: {
        text: `<b>${main.temp} °C</b> (feels ${main.feels} °C) · 0 °C line <b>${main.freezingM} m</b> · Gusts <b>${maxGust} km/h</b> · Snow <b>${main.snow} cm</b>`
      }
    }
  ];
  if ((slotName === '08:30' || isTest) && main.snow >= 10) {
    summaryWidgets.push({ textParagraph: { text: `❄️ <b>Powder alert:</b> ${main.snow} cm fresh snow!` } });
  }
  if (changes.length > 0) {
    summaryWidgets.push({ textParagraph: { text: changes.join('<br>') } });
  }

  const sections = [
    { widgets: summaryWidgets },
    ...data.map(r => {
      const widgets = [];
      if (r.note) {
        widgets.push({ textParagraph: { text: `<i>${r.category} — ${r.note}</i>` } });
      }
      widgets.push({
        image: {
          imageUrl: `${r.camUrl}?t=${ts}`,
          altText: r.name,
          onClick: { openLink: { url: r.pageUrl } }
        }
      });
      return { header: r.name, widgets };
    }),
    {
      widgets: [{
        buttonList: {
          buttons: [
            { text: 'Webcams', onClick: { openLink: { url: 'https://www.aletscharena.ch/hier-jetzt/live/webcams' } } },
            { text: 'Lift Status', onClick: { openLink: { url: 'https://www.aletscharena.ch/hier-jetzt/live/statusbericht/statusbericht-winter' } } },
            { text: 'Piste Map', onClick: { openLink: { url: 'https://www.aletscharena.ch/planen-buchen/winter/skifahren#c13116' } } },
            { text: 'Avalanche', onClick: { openLink: { url: 'https://www.slf.ch/en/avalanche-bulletin-and-snow-situation.html' } } }
          ]
        }
      }]
    }
  ];

  const postRes = UrlFetchApp.fetch(webhookUrl, {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    payload: JSON.stringify({
      cardsV2: [{
        cardId: `aletsch-${ts}`,
        card: { header: { title, subtitle: timeStr }, sections }
      }]
    }),
    muteHttpExceptions: true
  });
  if (postRes.getResponseCode() < 200 || postRes.getResponseCode() >= 300) {
    throw new Error('Google Chat webhook error: ' + postRes.getResponseCode());
  }

  if (!isTest) {
    const state = {};
    for (const r of data) state[r.key] = { category: r.category, gust: r.gust };
    props.setProperties({
      STATE_DATE: todayKey,
      STATE_SLOT: slotName || prevSlot || '',
      STATE_REGIONS: JSON.stringify(state)
    });
  }
}

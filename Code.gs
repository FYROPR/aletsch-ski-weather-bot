const REGIONS = [
  {
    key: 'moosfluh',
    name: 'Riederalp Moosfluh',
    header: 'Live: Riederalp Moosfluh (Piste)',
    lat: 46.395,
    lon: 8.037,
    elev: 2333,
    camUrl: 'https://wtvpict.feratel.com/picture/37/4182.jpeg',
    pageUrl: 'https://www.aletscharena.ch/webcam/webcam-moosfluh-aletschgletscher',
    alt: 'Riederalp Moosfluh live webcam'
  },
  {
    key: 'bettmeralp',
    name: 'Bettmeralp',
    header: 'Live: Aletsch Arena / Bettmeralp (Lifts & Piste)',
    lat: 46.389,
    lon: 8.065,
    elev: 1950,
    camUrl: 'https://wtvpict.feratel.com/picture/37/4120.jpeg',
    pageUrl: 'https://www.aletscharena.ch/webcam/webcam-bergstation-wurzenbord',
    alt: 'Bettmeralp Wurzenbord live webcam'
  },
  {
    key: 'bettmerhorn',
    name: 'Bettmerhorn',
    header: 'Live: Bettmerhorn - Aletschgletscher',
    lat: 46.404,
    lon: 8.079,
    elev: 2647,
    camUrl: 'https://webcam.aletscharena.ch/live/cam2.jpg',
    pageUrl: 'https://www.aletscharena.ch/webcam/webcam-bettmerhorn-aletschgletscher',
    alt: 'Bettmerhorn live webcam'
  },
  {
    key: 'fiescheralp',
    name: 'Fiescheralp',
    header: 'Live: Fiescheralp Kuhboden',
    lat: 46.418,
    lon: 8.109,
    elev: 2212,
    camUrl: 'https://storage4.roundshot.com/6254422fe3dd40.86427597/fiesch-eggishorn-1920-1080.jpg',
    pageUrl: 'https://www.aletscharena.ch/webcam/webcam-fiescheralp-kuhboden',
    alt: 'Fiescheralp live webcam'
  }
];

function buildWeatherUrl_() {
  const lats = REGIONS.map(r => r.lat).join(',');
  const lons = REGIONS.map(r => r.lon).join(',');
  const elevs = REGIONS.map(r => r.elev).join(',');
  return (
    `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&elevation=${elevs}` +
    '&current=temperature_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m' +
    '&daily=temperature_2m_max,temperature_2m_min,snowfall_sum,wind_speed_10m_max,precipitation_probability_max' +
    '&timezone=Europe%2FZurich&forecast_days=1'
  );
}

function getWeatherInfo(code, clouds) {
  const map = {
    0: ['Clear sky', 'Sunny'],
    1: ['Mainly clear', 'Sunny'],
    2: ['Partly cloudy', 'Partly Cloudy'],
    3: ['Overcast', 'Cloudy'],
    45: ['Fog', 'Foggy / Misty'],
    48: ['Depositing rime fog', 'Foggy / Misty'],
    51: ['Light drizzle', 'Raining'],
    53: ['Moderate drizzle', 'Raining'],
    55: ['Dense drizzle', 'Raining'],
    61: ['Slight rain', 'Raining'],
    63: ['Moderate rain', 'Raining'],
    65: ['Heavy rain', 'Raining'],
    71: ['Slight snowfall', 'Snowing'],
    73: ['Moderate snowfall', 'Snowing'],
    75: ['Heavy snowfall', 'Snowing'],
    77: ['Snow grains', 'Snowing'],
    80: ['Slight rain showers', 'Raining'],
    81: ['Moderate rain showers', 'Raining'],
    82: ['Violent rain showers', 'Raining'],
    85: ['Slight snow showers', 'Snowing'],
    86: ['Heavy snow showers', 'Snowing'],
    95: ['Thunderstorm', 'Stormy']
  };
  if (map[code]) return { label: map[code][0], category: map[code][1] };
  const cat = clouds >= 80 ? 'Cloudy' : clouds >= 35 ? 'Partly Cloudy' : 'Sunny';
  return { label: `Mixed conditions (WMO ${code})`, category: cat };
}

/**
 * Optional: if GEMINI_API_KEY is set in Script Properties, analyzes the 4 live webcam
 * images with Gemini Vision so each region gets a condition based on the actual photo.
 * Returns null if no key is set or if vision fails (gracefully falls back to Open-Meteo).
 */
function analyzeWebcamsWithGemini_(ts) {
  const key = (PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '').trim();
  if (!key) return null;

  try {
    const parts = [
      {
        text:
          'You are analyzing 4 live ski resort webcam images from Aletsch Arena, Switzerland, in this exact order: ' +
          REGIONS.map((r, i) => `${i + 1}) ${r.key}`).join(', ') +
          '. For each image, judge the ACTUAL visible weather and visibility (Sunny, Partly Cloudy, Cloudy, Foggy / Misty, Snowing, or Night/Dark) ' +
          'plus a very short visibility note (max 8 words). Respond ONLY with valid JSON object keyed by: moosfluh, bettmeralp, bettmerhorn, fiescheralp. ' +
          'Example value: {"condition":"Foggy / Misty","note":"Heavy fog on left, good near slope"}'
      }
    ];

    for (const r of REGIONS) {
      const imgRes = UrlFetchApp.fetch(`${r.camUrl}?t=${ts}`, { muteHttpExceptions: true });
      if (imgRes.getResponseCode() !== 200) continue;
      const b64 = Utilities.base64Encode(imgRes.getBlob().getBytes());
      parts.push({ text: `Image for ${r.key}:` });
      parts.push({ inline_data: { mime_type: 'image/jpeg', data: b64 } });
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`;
    const resp = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
      }),
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() !== 200) return null;

    const json = JSON.parse(resp.getContentText());
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    return JSON.parse(text);
  } catch (err) {
    Logger.log('Gemini Vision skipped: ' + err);
    return null;
  }
}

function testSendNow() {
  sendReport_(true);
}

function checkAndSendAletschReport() {
  sendReport_(false);
}

function sendReport_(force) {
  const props = PropertiesService.getScriptProperties();
  const webhookUrl = (props.getProperty('WEBHOOK_URL') || '').trim();
  if (!webhookUrl.startsWith('https://chat.googleapis.com/')) {
    throw new Error('Missing or invalid WEBHOOK_URL in Script Properties.');
  }

  const now = new Date();
  const tz = 'Europe/Zurich';
  const todayKey = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  const hour = Number(Utilities.formatDate(now, tz, 'H'));
  const minute = Number(Utilities.formatDate(now, tz, 'm'));
  const dateStr = Utilities.formatDate(now, tz, 'EEE dd MMM yyyy, HH:mm');

  const res = UrlFetchApp.fetch(buildWeatherUrl_(), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    throw new Error('Weather API error: ' + res.getResponseCode());
  }
  const weatherList = JSON.parse(res.getContentText());
  const regionData = REGIONS.map((r, i) => {
    const w = Array.isArray(weatherList) ? weatherList[i] : weatherList;
    const c = w.current;
    const d = w.daily;
    const info = getWeatherInfo(Number(c.weather_code), Number(c.cloud_cover));
    return {
      ...r,
      code: Number(c.weather_code),
      label: info.label,
      category: info.category,
      temp: Math.round(Number(c.temperature_2m) * 10) / 10,
      feels: Math.round(Number(c.apparent_temperature) * 10) / 10,
      wind: Math.round(Number(c.wind_speed_10m)),
      gust: Math.round(Number(c.wind_gusts_10m)),
      clouds: Number(c.cloud_cover),
      tMin: Math.round(Number(d.temperature_2m_min[0]) * 10) / 10,
      tMax: Math.round(Number(d.temperature_2m_max[0]) * 10) / 10,
      snow: Math.round(Number(d.snowfall_sum[0]) * 10) / 10,
      precipProb: Number(d.precipitation_probability_max[0])
    };
  });

  // Use Moosfluh / mid-mountain as the overall change-trigger reference
  const overall = regionData[0];
  const prevDate = props.getProperty('STATE_DATE');
  const prevCategory = prevDate === todayKey ? props.getProperty('STATE_CATEGORY') : null;
  const prevSlot = prevDate === todayKey ? props.getProperty('STATE_SLOT') : null;

  let slotName = null;
  let isScheduledSlot = false;
  if (hour === 8 && minute >= 45 && minute <= 59) {
    slotName = '08:50';
    isScheduledSlot = prevSlot !== '08:50';
  } else if (hour === 0 && minute >= 0 && minute <= 14) {
    slotName = '00:00';
    isScheduledSlot = prevSlot !== '00:00';
  } else if (hour === 14 && minute >= 0 && minute <= 14) {
    slotName = '14:00';
    isScheduledSlot = prevSlot !== '14:00';
  }

  const weatherChanged = prevCategory !== null && prevCategory !== overall.category;
  const inSkiHours = hour >= 8 && hour <= 16;

  if (!force && !isScheduledSlot && !(inSkiHours && weatherChanged)) {
    return;
  }

  const ts = Math.floor(Date.now() / 1000);
  const vision = analyzeWebcamsWithGemini_(ts);

  const cardTitle =
    !force && weatherChanged && !isScheduledSlot
      ? `Weather Change: ${prevCategory} -> ${overall.category}`
      : slotName
      ? `Aletsch Arena Ski Report (${slotName})`
      : 'Aletsch Arena Ski Report';

  const maxGust = Math.max(...regionData.map(r => r.gust));
  let verdict = 'Great conditions to ski — go for it!';
  if (maxGust >= 65 || regionData.some(r => [63, 65, 81, 82, 95].includes(r.code))) {
    verdict = 'Skip or wait — strong gusts or wet weather.';
  } else if (regionData.some(r => [45, 48, 75, 86].includes(r.code) || r.clouds >= 90)) {
    verdict = 'Check webcams carefully — low visibility / heavy snow possible.';
  } else if (maxGust >= 45) {
    verdict = 'Good to ski, but dress warm — gusty winds at the top.';
  }

  const regionSummaryWidgets = regionData.map(r => {
    const v = vision && vision[r.key] ? vision[r.key] : null;
    const condText = v
      ? `<b>${v.condition}</b> — ${v.note} <i>(from webcam)</i>`
      : `<b>${r.category}</b> — ${r.label} (${r.clouds}% clouds)`;
    return {
      decoratedText: {
        topLabel: `${r.name} (${r.elev} m)`,
        text: `${condText}<br>${r.temp} °C (feels ${r.feels} °C) · Wind ${r.wind} km/h (gusts ${r.gust})`
      }
    };
  });

  const sections = [
    {
      header: 'Overview & Per-Region Conditions',
      widgets: [
        { decoratedText: { topLabel: 'Ski Verdict', text: `<b>${verdict}</b>` } },
        ...regionSummaryWidgets,
        {
          decoratedText: {
            topLabel: 'Today Forecast',
            text: `${overall.tMin} °C to ${overall.tMax} °C · Snow: ${overall.snow} cm · Precip chance: ${overall.precipProb}%`
          }
        }
      ]
    },
    ...regionData.map(r => {
      const v = vision && vision[r.key] ? vision[r.key] : null;
      const caption = v
        ? `${v.condition} — ${v.note}`
        : `${r.category} · ${r.temp} °C · Wind ${r.wind} km/h (gusts ${r.gust})`;
      return {
        header: r.header,
        widgets: [
          { textParagraph: { text: `<b>${caption}</b>` } },
          {
            image: {
              imageUrl: `${r.camUrl}?t=${ts}`,
              altText: r.alt,
              onClick: { openLink: { url: r.pageUrl } }
            }
          }
        ]
      };
    }),
    {
      widgets: [{
        buttonList: {
          buttons: [
            { text: 'All Webcams', onClick: { openLink: { url: 'https://www.aletscharena.ch/hier-jetzt/live/webcams' } } },
            { text: 'Lift & Piste Status', onClick: { openLink: { url: 'https://www.aletscharena.ch/hier-jetzt/live/statusbericht/statusbericht-winter' } } }
          ]
        }
      }]
    }
  ];

  const payload = {
    cardsV2: [
      {
        cardId: `aletsch-report-${ts}`,
        card: {
          header: {
            title: cardTitle,
            subtitle: `${dateStr} (Europe/Zurich)`
          },
          sections
        }
      }
    ]
  };

  const postRes = UrlFetchApp.fetch(webhookUrl, {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  if (postRes.getResponseCode() < 200 || postRes.getResponseCode() >= 300) {
    throw new Error('Google Chat webhook error: ' + postRes.getResponseCode() + ' ' + postRes.getContentText());
  }

  props.setProperties({
    STATE_DATE: todayKey,
    STATE_CATEGORY: overall.category,
    STATE_SLOT: slotName || prevSlot || ''
  });
}

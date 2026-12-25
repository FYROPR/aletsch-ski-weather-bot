const REGIONS = [
  {
    key: 'moosfluh',
    name: 'Riederalp Moosfluh',
    elev: 2333,
    lat: 46.395,
    lon: 8.037,
    header: 'Live: Riederalp Moosfluh (Piste)',
    camUrl: 'https://wtvpict.feratel.com/picture/37/4182.jpeg',
    pageUrl: 'https://www.aletscharena.ch/webcam/webcam-moosfluh-aletschgletscher',
    alt: 'Riederalp Moosfluh live webcam'
  },
  {
    key: 'bettmeralp',
    name: 'Bettmeralp',
    elev: 1950,
    lat: 46.389,
    lon: 8.065,
    header: 'Live: Aletsch Arena / Bettmeralp (Lifts & Piste)',
    camUrl: 'https://wtvpict.feratel.com/picture/37/4120.jpeg',
    pageUrl: 'https://www.aletscharena.ch/webcam/webcam-bergstation-wurzenbord',
    alt: 'Bettmeralp Wurzenbord live webcam'
  },
  {
    key: 'bettmerhorn',
    name: 'Bettmerhorn',
    elev: 2647,
    lat: 46.404,
    lon: 8.079,
    header: 'Live: Bettmerhorn - Aletschgletscher',
    camUrl: 'https://webcam.aletscharena.ch/live/cam2.jpg',
    pageUrl: 'https://www.aletscharena.ch/webcam/webcam-bettmerhorn-aletschgletscher',
    alt: 'Bettmerhorn live webcam'
  },
  {
    key: 'fiescheralp',
    name: 'Fiescheralp',
    elev: 2212,
    lat: 46.418,
    lon: 8.109,
    header: 'Live: Fiescheralp Kuhboden',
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

function windBand_(gust) {
  if (gust >= 65) return 'very_strong';
  if (gust >= 45) return 'strong';
  return 'normal';
}

function computeChanges_(prevRegions, currentRegions) {
  const changes = [];
  if (!prevRegions) return changes;

  for (const r of currentRegions) {
    const prev = prevRegions[r.key];
    if (!prev) continue;

    if (prev.category && prev.category !== r.category) {
      changes.push(`<b>${r.name} (${r.elev} m):</b> ${prev.category} → ${r.category}`);
    }
    const prevWindBand = windBand_(Number(prev.gust || 0));
    const curWindBand = windBand_(r.gust);
    if (prevWindBand !== curWindBand && Math.abs(r.gust - Number(prev.gust || 0)) >= 8) {
      changes.push(`<b>${r.name} (${r.elev} m):</b> Wind gusts ${Math.round(prev.gust)} → ${r.gust} km/h`);
    }
  }
  return changes;
}

function checkAndSendAletschReport() {
  sendReport_(false, 'WEBHOOK_URL', null);
}

/**
 * Safe test runner: sends a simulated "what changed & where" alert strictly to
 * TEST_WEBHOOK_URL (the private "Aletsch Bot Test" Space), never to the main channel.
 */
function testWeatherChangeInTestChannel() {
  const simulatedPrev = {
    moosfluh: { category: 'Foggy / Misty', gust: 32 },
    bettmeralp: { category: 'Cloudy', gust: 25 },
    bettmerhorn: { category: 'Partly Cloudy', gust: 40 },
    fiescheralp: { category: 'Sunny', gust: 38 }
  };
  sendReport_(true, 'TEST_WEBHOOK_URL', simulatedPrev);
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

  const overall = regionData[0];
  const prevDate = props.getProperty('STATE_DATE');
  const prevSlot = prevDate === todayKey ? props.getProperty('STATE_SLOT') : null;
  let prevRegions = overridePrevRegions;
  if (!prevRegions && prevDate === todayKey) {
    try {
      prevRegions = JSON.parse(props.getProperty('STATE_REGIONS') || 'null');
    } catch (e) {
      prevRegions = null;
    }
  }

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

  const changes = computeChanges_(prevRegions, regionData);
  const inSkiHours = hour >= 8 && hour <= 16;

  if (!force && !isScheduledSlot && !(inSkiHours && changes.length > 0)) {
    return;
  }

  const isTest = webhookPropName === 'TEST_WEBHOOK_URL';
  const cardTitle = isTest
    ? 'TEST — Weather Change Alert'
    : changes.length > 0 && !isScheduledSlot
    ? 'Weather Change Alert — Aletsch Arena'
    : slotName
    ? `Aletsch Arena Ski Report (${slotName})`
    : 'Aletsch Arena Ski Report';

  const maxGust = Math.max(...regionData.map(r => r.gust));
  let verdict = 'Great conditions to ski — check webcams below!';
  if (maxGust >= 65 || regionData.some(r => [63, 65, 81, 82, 95].includes(r.code))) {
    verdict = 'Caution — strong gusts or wet weather reported.';
  } else if (regionData.some(r => [45, 48, 75, 86].includes(r.code))) {
    verdict = 'Check webcams carefully — fog or heavy snow reported.';
  } else if (maxGust >= 45) {
    verdict = 'Dress warm — gusty winds at higher elevations.';
  }

  const sections = [];

  if (changes.length > 0) {
    sections.push({
      header: isTest ? 'What Changed & Where (SIMULATED TEST)' : 'What Changed & Where (Forecast Data)',
      widgets: changes.map(line => ({ textParagraph: { text: `• ${line}` } }))
    });
  }

  sections.push({
    header: 'Weather Overview (Open-Meteo, ~2,200 m)',
    widgets: [
      { decoratedText: { topLabel: 'Ski Verdict', text: `<b>${verdict}</b>` } },
      { decoratedText: { topLabel: 'Temperature', text: `${overall.temp} °C (feels ${overall.feels} °C) | Today: ${overall.tMin} °C to ${overall.tMax} °C` } },
      { decoratedText: { topLabel: 'Wind (Peak across area)', text: `${overall.wind} km/h (gusts up to ${maxGust} km/h)` } },
      { decoratedText: { topLabel: 'Snow / Precip Today', text: `${overall.snow} cm snowfall forecast | Precip chance: ${overall.precipProb}%` } }
    ]
  });

  const ts = Math.floor(Date.now() / 1000);
  for (const r of regionData) {
    sections.push({
      header: r.header,
      widgets: [
        {
          image: {
            imageUrl: `${r.camUrl}?t=${ts}`,
            altText: r.alt,
            onClick: { openLink: { url: r.pageUrl } }
          }
        }
      ]
    });
  }

  sections.push({
    widgets: [{
      buttonList: {
        buttons: [
          { text: 'All Webcams', onClick: { openLink: { url: 'https://www.aletscharena.ch/hier-jetzt/live/webcams' } } },
          { text: 'Lift & Piste Status', onClick: { openLink: { url: 'https://www.aletscharena.ch/hier-jetzt/live/statusbericht/statusbericht-winter' } } }
        ]
      }
    }]
  });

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

  // Only update real state when posting to the real production channel
  if (!isTest) {
    const newRegionsState = {};
    for (const r of regionData) {
      newRegionsState[r.key] = { category: r.category, gust: r.gust };
    }
    props.setProperties({
      STATE_DATE: todayKey,
      STATE_CATEGORY: overall.category,
      STATE_SLOT: slotName || prevSlot || '',
      STATE_REGIONS: JSON.stringify(newRegionsState)
    });
  }
}

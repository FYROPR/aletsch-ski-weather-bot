const WEATHER_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=46.404&longitude=8.066&elevation=2200' +
  '&current=temperature_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m' +
  '&daily=temperature_2m_max,temperature_2m_min,snowfall_sum,wind_speed_10m_max,precipitation_probability_max' +
  '&timezone=Europe%2FZurich&forecast_days=1';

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

  const res = UrlFetchApp.fetch(WEATHER_URL, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    throw new Error('Weather API error: ' + res.getResponseCode());
  }
  const w = JSON.parse(res.getContentText());
  const c = w.current;
  const d = w.daily;

  const info = getWeatherInfo(Number(c.weather_code), Number(c.cloud_cover));
  const cond = info.label;
  const category = info.category;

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

  const weatherChanged = prevCategory !== null && prevCategory !== category;
  const inSkiHours = hour >= 8 && hour <= 16;

  if (!force && !isScheduledSlot && !(inSkiHours && weatherChanged)) {
    return;
  }

  const cardTitle =
    !force && weatherChanged && !isScheduledSlot
      ? `Weather Change: ${prevCategory} -> ${category}`
      : slotName
      ? `Aletsch Arena Ski Report (${slotName})`
      : 'Aletsch Arena Ski Report';

  const temp = Math.round(Number(c.temperature_2m) * 10) / 10;
  const feels = Math.round(Number(c.apparent_temperature) * 10) / 10;
  const wind = Math.round(Number(c.wind_speed_10m));
  const gust = Math.round(Number(c.wind_gusts_10m));
  const clouds = Number(c.cloud_cover);
  const tMin = Math.round(Number(d.temperature_2m_min[0]) * 10) / 10;
  const tMax = Math.round(Number(d.temperature_2m_max[0]) * 10) / 10;
  const snow = Math.round(Number(d.snowfall_sum[0]) * 10) / 10;
  const precipProb = Number(d.precipitation_probability_max[0]);

  let verdict = 'Great conditions to ski — go for it!';
  if (gust >= 65 || [63, 65, 81, 82, 95].includes(Number(c.weather_code))) {
    verdict = 'Skip or wait — strong gusts or wet weather.';
  } else if ([45, 48, 75, 86].includes(Number(c.weather_code)) || clouds >= 90) {
    verdict = 'Check webcams carefully — low visibility / heavy snow possible.';
  } else if (gust >= 45) {
    verdict = 'Good to ski, but dress warm — gusty winds at the top.';
  }

  const ts = Math.floor(Date.now() / 1000);
  const payload = {
    cardsV2: [
      {
        cardId: `aletsch-report-${ts}`,
        card: {
          header: {
            title: cardTitle,
            subtitle: `${dateStr} (Europe/Zurich)`
          },
          sections: [
            {
              header: 'Weather at 2,200 m',
              widgets: [
                { decoratedText: { topLabel: 'Ski Verdict', text: `<b>${verdict}</b>` } },
                { decoratedText: { topLabel: 'Conditions', text: `${category} — ${cond} (Cloud cover: ${clouds}%)` } },
                { decoratedText: { topLabel: 'Temperature', text: `${temp} °C (feels like ${feels} °C) | Today: ${tMin} °C to ${tMax} °C` } },
                { decoratedText: { topLabel: 'Wind', text: `${wind} km/h (gusts up to ${gust} km/h)` } },
                { decoratedText: { topLabel: 'Snow / Precip Today', text: `${snow} cm snowfall forecast | Precip chance: ${precipProb}%` } }
              ]
            },
            {
              header: 'Live: Riederalp Moosfluh (Piste)',
              widgets: [{
                image: {
                  imageUrl: `https://wtvpict.feratel.com/picture/37/4182.jpeg?t=${ts}`,
                  altText: 'Riederalp Moosfluh live webcam',
                  onClick: { openLink: { url: 'https://www.aletscharena.ch/webcam/webcam-moosfluh-aletschgletscher' } }
                }
              }]
            },
            {
              header: 'Live: Aletsch Arena / Bettmeralp (Lifts & Piste)',
              widgets: [{
                image: {
                  imageUrl: `https://wtvpict.feratel.com/picture/37/4120.jpeg?t=${ts}`,
                  altText: 'Bettmeralp Wurzenbord live webcam',
                  onClick: { openLink: { url: 'https://www.aletscharena.ch/webcam/webcam-bergstation-wurzenbord' } }
                }
              }]
            },
            {
              header: 'Live: Bettmerhorn - Aletschgletscher',
              widgets: [{
                image: {
                  imageUrl: `https://webcam.aletscharena.ch/live/cam2.jpg?t=${ts}`,
                  altText: 'Bettmerhorn live webcam',
                  onClick: { openLink: { url: 'https://www.aletscharena.ch/webcam/webcam-bettmerhorn-aletschgletscher' } }
                }
              }]
            },
            {
              header: 'Live: Fiescheralp Kuhboden',
              widgets: [{
                image: {
                  imageUrl: `https://storage4.roundshot.com/6254422fe3dd40.86427597/fiesch-eggishorn-1920-1080.jpg?t=${ts}`,
                  altText: 'Fiescheralp live webcam',
                  onClick: { openLink: { url: 'https://www.aletscharena.ch/webcam/webcam-fiescheralp-kuhboden' } }
                }
              }]
            },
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
          ]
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
    STATE_CATEGORY: category,
    STATE_SLOT: slotName || prevSlot || ''
  });
}

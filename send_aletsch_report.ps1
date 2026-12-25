param(
    [ValidateSet('Force', 'Auto')]
    [string]$Mode = 'Force'
)

$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$webhookFile = Join-Path $scriptDir 'webhook.url'
$stateFile = Join-Path $scriptDir 'last_weather_state.json'

if (-not (Test-Path $webhookFile)) {
    throw "Missing webhook URL file: $webhookFile"
}
$webhookUrl = (Get-Content -Path $webhookFile -Raw).Trim()
if (-not $webhookUrl -or -not $webhookUrl.StartsWith('https://chat.googleapis.com/')) {
    throw "Invalid or missing webhook URL in $webhookFile"
}

$zurichTz = [System.TimeZoneInfo]::FindSystemTimeZoneById('W. Europe Standard Time')
$nowLocal = [System.TimeZoneInfo]::ConvertTimeFromUtc([DateTime]::UtcNow, $zurichTz)
$dateStr = $nowLocal.ToString('ddd dd MMM yyyy, HH:mm')
$hhmm = $nowLocal.ToString('HH:mm')
$todayKey = $nowLocal.ToString('yyyy-MM-dd')

# Fetch live weather for Aletsch Arena (~2200m elevation, Europe/Zurich)
$weatherUrl = 'https://api.open-meteo.com/v1/forecast?latitude=46.404&longitude=8.066&elevation=2200&current=temperature_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m&daily=temperature_2m_max,temperature_2m_min,snowfall_sum,wind_speed_10m_max,precipitation_probability_max&timezone=Europe%2FZurich&forecast_days=1'
$w = Invoke-RestMethod -Uri $weatherUrl -UseBasicParsing

$c = $w.current
$d = $w.daily

function Get-WeatherInfo {
    param([int]$code, [int]$clouds)
    switch ($code) {
        0 { @{ Label = 'Clear sky'; Category = 'Sunny' } }
        1 { @{ Label = 'Mainly clear'; Category = 'Sunny' } }
        2 { @{ Label = 'Partly cloudy'; Category = 'Partly Cloudy' } }
        3 { @{ Label = 'Overcast'; Category = 'Cloudy' } }
        45 { @{ Label = 'Fog'; Category = 'Foggy / Misty' } }
        48 { @{ Label = 'Depositing rime fog'; Category = 'Foggy / Misty' } }
        51 { @{ Label = 'Light drizzle'; Category = 'Raining' } }
        53 { @{ Label = 'Moderate drizzle'; Category = 'Raining' } }
        55 { @{ Label = 'Dense drizzle'; Category = 'Raining' } }
        61 { @{ Label = 'Slight rain'; Category = 'Raining' } }
        63 { @{ Label = 'Moderate rain'; Category = 'Raining' } }
        65 { @{ Label = 'Heavy rain'; Category = 'Raining' } }
        71 { @{ Label = 'Slight snowfall'; Category = 'Snowing' } }
        73 { @{ Label = 'Moderate snowfall'; Category = 'Snowing' } }
        75 { @{ Label = 'Heavy snowfall'; Category = 'Snowing' } }
        77 { @{ Label = 'Snow grains'; Category = 'Snowing' } }
        80 { @{ Label = 'Slight rain showers'; Category = 'Raining' } }
        81 { @{ Label = 'Moderate rain showers'; Category = 'Raining' } }
        82 { @{ Label = 'Violent rain showers'; Category = 'Raining' } }
        85 { @{ Label = 'Slight snow showers'; Category = 'Snowing' } }
        86 { @{ Label = 'Heavy snow showers'; Category = 'Snowing' } }
        95 { @{ Label = 'Thunderstorm'; Category = 'Stormy' } }
        default {
            $cat = if ($clouds -ge 80) { 'Cloudy' } elseif ($clouds -ge 35) { 'Partly Cloudy' } else { 'Sunny' }
            @{ Label = "Mixed conditions (WMO $code)"; Category = $cat }
        }
    }
}

$info = Get-WeatherInfo -code ([int]$c.weather_code) -clouds ([int]$c.cloud_cover)
$cond = $info.Label
$category = $info.Category

$temp = [math]::Round([double]$c.temperature_2m, 1)
$feels = [math]::Round([double]$c.apparent_temperature, 1)
$wind = [math]::Round([double]$c.wind_speed_10m, 0)
$gust = [math]::Round([double]$c.wind_gusts_10m, 0)
$clouds = [int]$c.cloud_cover
$tMin = [math]::Round([double]$d.temperature_2m_min[0], 1)
$tMax = [math]::Round([double]$d.temperature_2m_max[0], 1)
$snow = [math]::Round([double]$d.snowfall_sum[0], 1)
$precipProb = [int]$d.precipitation_probability_max[0]

# Load previous weather state
$prevCategory = $null
$prevSlot = $null
if (Test-Path $stateFile) {
    try {
        $prev = Get-Content -Path $stateFile -Raw | ConvertFrom-Json
        if ($prev.date -eq $todayKey) {
            $prevCategory = $prev.category
            $prevSlot = $prev.lastScheduledSlot
        }
    } catch { }
}

$isScheduledSlot = $false
$slotName = $null
if ($nowLocal.Hour -eq 8 -and $nowLocal.Minute -ge 45 -and $nowLocal.Minute -le 59) {
    $slotName = '08:50'
    $isScheduledSlot = ($prevSlot -ne '08:50')
} elseif ($nowLocal.Hour -eq 0 -and $nowLocal.Minute -ge 0 -and $nowLocal.Minute -le 14) {
    $slotName = '00:00'
    $isScheduledSlot = ($prevSlot -ne '00:00')
} elseif ($nowLocal.Hour -eq 14 -and $nowLocal.Minute -ge 0 -and $nowLocal.Minute -le 14) {
    $slotName = '14:00'
    $isScheduledSlot = ($prevSlot -ne '14:00')
}

$weatherChanged = ($null -ne $prevCategory -and $prevCategory -ne $category)
$inSkiHours = ($nowLocal.Hour -ge 8 -and $nowLocal.Hour -le 16)

if ($Mode -eq 'Auto' -and -not ($isScheduledSlot -or ($inSkiHours -and $weatherChanged))) {
    Write-Output "SKIP: No scheduled update or weather change ($category, prev: $prevCategory, $hhmm)"
    exit 0
}

$cardTitle = if ($Mode -eq 'Auto' -and $weatherChanged -and -not $isScheduledSlot) {
    "Weather Change: $prevCategory -> $category"
} elseif ($slotName) {
    "Aletsch Arena Ski Report ($slotName)"
} else {
    "Aletsch Arena Ski Report"
}

$verdict = if ($gust -ge 65 -or $c.weather_code -in 63,65,81,82,95) {
    'Skip or wait — strong gusts or wet weather.'
} elseif ($c.weather_code -in 45,48,75,86 -or $clouds -ge 90) {
    'Check webcams carefully — low visibility / heavy snow possible.'
} elseif ($gust -ge 45) {
    'Good to ski, but dress warm — gusty winds at the top.'
} else {
    'Great conditions to ski — go for it!'
}

$ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()

# 4 direct live webcam snapshots
$moosfluhUrl = "https://wtvpict.feratel.com/picture/37/4182.jpeg?t=$ts"
$bettmeralpUrl = "https://wtvpict.feratel.com/picture/37/4120.jpeg?t=$ts"
$bettmerhornUrl = "https://webcam.aletscharena.ch/live/cam2.jpg?t=$ts"
$fiescheralpUrl = "https://storage4.roundshot.com/6254422fe3dd40.86427597/fiesch-eggishorn-1920-1080.jpg?t=$ts"

$payload = @{
    cardsV2 = @(
        @{
            cardId = "aletsch-report-$ts"
            card = @{
                header = @{
                    title = $cardTitle
                    subtitle = "$dateStr (Europe/Zurich)"
                }
                sections = @(
                    @{
                        header = "Weather at 2,200 m"
                        widgets = @(
                            @{
                                decoratedText = @{
                                    topLabel = "Ski Verdict"
                                    text = "<b>$verdict</b>"
                                }
                            },
                            @{
                                decoratedText = @{
                                    topLabel = "Conditions"
                                    text = "$category — $cond (Cloud cover: $clouds%)"
                                }
                            },
                            @{
                                decoratedText = @{
                                    topLabel = "Temperature"
                                    text = "$temp °C (feels like $feels °C) | Today: $tMin °C to $tMax °C"
                                }
                            },
                            @{
                                decoratedText = @{
                                    topLabel = "Wind"
                                    text = "$wind km/h (gusts up to $gust km/h)"
                                }
                            },
                            @{
                                decoratedText = @{
                                    topLabel = "Snow / Precip Today"
                                    text = "$snow cm snowfall forecast | Precip chance: $precipProb%"
                                }
                            }
                        )
                    },
                    @{
                        header = "Live: Riederalp Moosfluh (Piste)"
                        widgets = @(
                            @{
                                image = @{
                                    imageUrl = $moosfluhUrl
                                    altText = "Riederalp Moosfluh live webcam"
                                    onClick = @{
                                        openLink = @{ url = "https://www.aletscharena.ch/webcam/webcam-moosfluh-aletschgletscher" }
                                    }
                                }
                            }
                        )
                    },
                    @{
                        header = "Live: Aletsch Arena / Bettmeralp (Lifts & Piste)"
                        widgets = @(
                            @{
                                image = @{
                                    imageUrl = $bettmeralpUrl
                                    altText = "Bettmeralp Wurzenbord live webcam"
                                    onClick = @{
                                        openLink = @{ url = "https://www.aletscharena.ch/webcam/webcam-bergstation-wurzenbord" }
                                    }
                                }
                            }
                        )
                    },
                    @{
                        header = "Live: Bettmerhorn - Aletschgletscher"
                        widgets = @(
                            @{
                                image = @{
                                    imageUrl = $bettmerhornUrl
                                    altText = "Bettmerhorn live webcam"
                                    onClick = @{
                                        openLink = @{ url = "https://www.aletscharena.ch/webcam/webcam-bettmerhorn-aletschgletscher" }
                                    }
                                }
                            }
                        )
                    },
                    @{
                        header = "Live: Fiescheralp Kuhboden"
                        widgets = @(
                            @{
                                image = @{
                                    imageUrl = $fiescheralpUrl
                                    altText = "Fiescheralp live webcam"
                                    onClick = @{
                                        openLink = @{ url = "https://www.aletscharena.ch/webcam/webcam-fiescheralp-kuhboden" }
                                    }
                                }
                            }
                        )
                    },
                    @{
                        widgets = @(
                            @{
                                buttonList = @{
                                    buttons = @(
                                        @{
                                            text = "All Webcams"
                                            onClick = @{ openLink = @{ url = "https://www.aletscharena.ch/hier-jetzt/live/webcams" } }
                                        },
                                        @{
                                            text = "Lift & Piste Status"
                                            onClick = @{ openLink = @{ url = "https://www.aletscharena.ch/hier-jetzt/live/statusbericht/statusbericht-winter" } }
                                        }
                                    )
                                }
                            }
                        )
                    }
                )
            }
        }
    )
}

$json = $payload | ConvertTo-Json -Depth 12
$bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
$resp = Invoke-RestMethod -Uri $webhookUrl -Method Post -ContentType 'application/json; charset=utf-8' -Body $bytes -UseBasicParsing

# Persist state after successful send
$newState = @{
    date = $todayKey
    category = $category
    lastScheduledSlot = if ($slotName) { $slotName } else { $prevSlot }
    lastSent = $nowLocal.ToString('o')
}
$newState | ConvertTo-Json | Set-Content -Path $stateFile -Encoding UTF8

Write-Output "SENT OK ($cardTitle): $($resp.name)"

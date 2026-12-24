import React, { useState, useEffect } from 'react';
import { Cloud, Sun, CloudRain, CloudSnow, Wind } from 'lucide-react';
import { WeatherConfig } from '../types';

interface WeatherDisplayProps {
  config?: WeatherConfig;
}

const WEATHER_CODE_TEXT: Record<number, string> = {
  0: '晴',
  1: '晴间多云',
  2: '多云',
  3: '阴',
  45: '雾',
  48: '雾凇',
  51: '小毛毛雨',
  53: '毛毛雨',
  55: '大毛毛雨',
  56: '冻毛毛雨',
  57: '强冻毛毛雨',
  61: '小雨',
  63: '中雨',
  65: '大雨',
  66: '冻雨',
  67: '强冻雨',
  71: '小雪',
  73: '中雪',
  75: '大雪',
  77: '雪粒',
  80: '小阵雨',
  81: '阵雨',
  82: '强阵雨',
  85: '小阵雪',
  86: '大阵雪',
  95: '雷阵雨',
  96: '雷阵雨伴冰雹',
  99: '强雷阵雨伴冰雹',
};

function formatCelsius(value: number, unit: 'celsius' | 'fahrenheit') {
  if (!Number.isFinite(value)) return '';
  if (unit === 'fahrenheit') return `${Math.round((value * 9) / 5 + 32)}°F`;
  return `${Math.round(value)}°C`;
}

const WeatherDisplay: React.FC<WeatherDisplayProps> = ({ config }) => {
  const [weatherText, setWeatherText] = useState<string | null>(null);
  const [region, setRegion] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isHovering, setIsHovering] = useState(false);

  const getWeatherIcon = (text: string) => {
    const t = text.toLowerCase();
    if (t.includes('晴') || t.includes('sunny')) return <Sun className="w-4 h-4 text-yellow-500" />;
    if (t.includes('云') || t.includes('cloud')) return <Cloud className="w-4 h-4 text-gray-500" />;
    if (t.includes('雨') || t.includes('rain')) return <CloudRain className="w-4 h-4 text-blue-500" />;
    if (t.includes('雪') || t.includes('snow')) return <CloudSnow className="w-4 h-4 text-blue-300" />;
    if (t.includes('风') || t.includes('wind')) return <Wind className="w-4 h-4 text-gray-600" />;
    return <Sun className="w-4 h-4 text-yellow-500" />;
  };

  useEffect(() => {
    if (!config || !config.enabled) {
      setWeatherText(null);
      setRegion(null);
      return;
    }

    const unit = config.unit === 'fahrenheit' ? 'fahrenheit' : 'celsius';

    const fetchWeather = async () => {
      setLoading(true);
      try {
        if (config.provider === 'jinrishici') {
          const res = await fetch('https://v2.jinrishici.com/info');
          if (res.ok) {
            const data = await res.json();
            const wd = data.data?.weatherData;
            if (wd) {
              const temp = Number(wd.temperature);
              const tempText = Number.isFinite(temp) ? formatCelsius(temp, unit) : '';
              setWeatherText([wd.weather, tempText].filter(Boolean).join(' '));
              setRegion(wd.region || wd.city || null);
            }
          }
        } else if (config.provider === 'qweather' && config.qweatherApiKey && config.qweatherLocation) {
          const host = config.qweatherHost || 'devapi.qweather.com';
          const res = await fetch(
            `https://${host}/v7/weather/now?location=${encodeURIComponent(config.qweatherLocation)}&key=${encodeURIComponent(config.qweatherApiKey)}`,
          );
          if (res.ok) {
            const data = await res.json();
            if (data.now) {
              const temp = Number(data.now.temp);
              const tempText = Number.isFinite(temp) ? formatCelsius(temp, unit) : '';
              let city = config.qweatherLocation;
              try {
                const geoRes = await fetch(
                  `https://geoapi.qweather.com/v2/city/lookup?location=${encodeURIComponent(config.qweatherLocation)}&key=${encodeURIComponent(config.qweatherApiKey)}&number=1`,
                );
                if (geoRes.ok) {
                  const geo = await geoRes.json();
                  const loc = geo.location?.[0];
                  if (loc?.name) {
                    city = loc.adm1 && loc.adm1 !== loc.name ? `${loc.name} ${loc.adm1}` : loc.name;
                  }
                }
              } catch {
                // Keep the configured location when GeoAPI is unavailable.
              }
              setWeatherText([data.now.text, tempText].filter(Boolean).join(' '));
              setRegion(city);
            }
          }
        } else if (config.provider === 'openweather' && config.openweatherApiKey) {
          const city = config.openweatherCity || 'Beijing';
          const units = unit === 'fahrenheit' ? 'imperial' : 'metric';
          const res = await fetch(
            `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(city)}&appid=${encodeURIComponent(config.openweatherApiKey)}&units=${units}&lang=zh_cn`,
          );
          if (res.ok) {
            const data = await res.json();
            const desc = data.weather?.[0]?.description || data.weather?.[0]?.main || '';
            const temp = Number(data.main?.temp);
            const tempText = Number.isFinite(temp)
              ? `${Math.round(temp)}${unit === 'fahrenheit' ? '°F' : '°C'}`
              : '';
            setWeatherText([desc, tempText].filter(Boolean).join(' '));
            setRegion([data.name, data.sys?.country].filter(Boolean).join(', ') || null);
          }
        } else if (config.provider === 'visualcrossing' && config.visualcrossingApiKey && config.visualcrossingLocation) {
          const unitGroup = unit === 'fahrenheit' ? 'us' : 'metric';
          const res = await fetch(
            `https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline/${encodeURIComponent(config.visualcrossingLocation)}/today?unitGroup=${unitGroup}&key=${encodeURIComponent(config.visualcrossingApiKey)}&contentType=json&lang=zh`,
          );
          if (res.ok) {
            const data = await res.json();
            const today = data.days?.[0];
            if (today) {
              const temp = Number(today.temp);
              const tempText = Number.isFinite(temp)
                ? `${Math.round(temp)}${unit === 'fahrenheit' ? '°F' : '°C'}`
                : '';
              setWeatherText([today.conditions, tempText].filter(Boolean).join(' '));
              setRegion(data.resolvedAddress || data.address || config.visualcrossingLocation);
            }
          }
        } else if (config.provider === 'accuweather' && config.accuweatherApiKey && config.accuweatherLocationKey) {
          const res = await fetch(
            `https://dataservice.accuweather.com/currentconditions/v1/${encodeURIComponent(config.accuweatherLocationKey)}?apikey=${encodeURIComponent(config.accuweatherApiKey)}&details=false&language=zh-cn`,
          );
          if (res.ok) {
            const data = await res.json();
            const current = Array.isArray(data) ? data[0] : null;
            if (current) {
              const tempObj = unit === 'fahrenheit' ? current.Temperature?.Imperial : current.Temperature?.Metric;
              const temp = Number(tempObj?.Value);
              const tempText = Number.isFinite(temp)
                ? `${Math.round(temp)}${unit === 'fahrenheit' ? '°F' : '°C'}`
                : '';
              let city = config.accuweatherLocationKey;
              try {
                const locRes = await fetch(
                  `https://dataservice.accuweather.com/locations/v1/${encodeURIComponent(config.accuweatherLocationKey)}?apikey=${encodeURIComponent(config.accuweatherApiKey)}&language=zh-cn`,
                );
                if (locRes.ok) {
                  const loc = await locRes.json();
                  city = [loc.LocalizedName, loc.AdministrativeArea?.LocalizedName].filter(Boolean).join(' ') || city;
                }
              } catch {
                // Keep the location key when the location lookup is unavailable.
              }
              setWeatherText([current.WeatherText, tempText].filter(Boolean).join(' '));
              setRegion(city);
            }
          }
        } else if (config.provider === 'open-meteo' && config.openMeteoCity) {
          const geoRes = await fetch(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(config.openMeteoCity)}&count=1&language=zh&format=json`,
          );
          if (geoRes.ok) {
            const geo = await geoRes.json();
            const place = geo.results?.[0];
            if (place) {
              const res = await fetch(
                `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code&temperature_unit=${unit}&timezone=auto`,
              );
              if (res.ok) {
                const data = await res.json();
                const current = data.current;
                if (current) {
                  const code = Number(current.weather_code);
                  const text = WEATHER_CODE_TEXT[code] || '天气';
                  const temp = Number(current.temperature_2m);
                  const tempText = Number.isFinite(temp)
                    ? `${Math.round(temp)}${unit === 'fahrenheit' ? '°F' : '°C'}`
                    : '';
                  setWeatherText([text, tempText].filter(Boolean).join(' '));
                  setRegion([place.name, place.admin1].filter(Boolean).join(' ') || null);
                }
              }
            }
          }
        }
      } catch (e) {
        console.error('Weather fetch error:', e);
      } finally {
        setLoading(false);
      }
    };

    setWeatherText(null);
    setRegion(null);
    fetchWeather();
    const interval = setInterval(fetchWeather, 30 * 60 * 1000);
    return () => clearInterval(interval);
  }, [config]);

  if (!config || !config.enabled) return null;

  if (loading && !weatherText) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 bg-slate-200 dark:bg-slate-700 rounded-full text-xs text-slate-500 dark:text-slate-400 h-9 min-w-10 leading-none">
        <Cloud className="w-4 h-4 animate-pulse" />
        <span className="hidden md:inline">加载中...</span>
      </div>
    );
  }

  if (!weatherText) return null;

  return (
    <div
      className="relative flex items-center gap-2 bg-slate-200 dark:bg-slate-700 rounded-full px-3 py-2 h-9 min-w-10 leading-none cursor-default group"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
    >
      {getWeatherIcon(weatherText)}
      <span className="text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
        {weatherText}
      </span>
      {isHovering && region && (
        <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 px-3 py-2 bg-slate-800 dark:bg-slate-900 text-white text-xs rounded-lg shadow-lg whitespace-nowrap z-50 pointer-events-none">
          <div className="text-slate-300">城市：{region}</div>
          <div>天气：{weatherText}</div>
        </div>
      )}
    </div>
  );
};

export default WeatherDisplay;

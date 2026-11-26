import { describeWeather } from '@/domain/facadeWeather';

/** Background gradient (top, bottom) by condition and day/night. */
export function weatherGradient(code: number, isDay: boolean): [string, string] {
  const icon = describeWeather(code).icon;
  if (!isDay) {
    return icon === 'sunny' || icon === 'partly-sunny'
      ? ['#0B1633', '#26396B']
      : ['#10162B', '#2C3350'];
  }
  switch (icon) {
    case 'sunny':
      return ['#2F7FE0', '#7CC4F5'];
    case 'partly-sunny':
      return ['#3F86D8', '#8EBBE6'];
    case 'rainy':
      return ['#3C5068', '#6F849A'];
    case 'thunderstorm':
      return ['#2E3547', '#59607A'];
    case 'snow':
      return ['#6F8BA8', '#C5D4E3'];
    default:
      return ['#52708F', '#8FA6BE'];
  }
}

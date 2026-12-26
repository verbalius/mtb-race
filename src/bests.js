// Best times. A time only counts against others set with the same downhill help and in the same kind of weather.
import { WEATHER } from './weather.js';
const HELP = { help: 'brake for me', bit: 'a bit of help', free: 'on my own' };
/** dry, wet, snow, ice or changeable: what the weather choice means for a time. 'random' is only known once the race has started, from `sky` */
export const airOf = (weather, sky) => {
  if (weather === 'changeable') return weather;
  const w = WEATHER[weather] || WEATHER[sky];
  return w ? (w.ice > 0.5 ? 'ice' : w.snow > 0.5 ? 'snow' : w.wet > 0.35 ? 'wet' : 'dry') : null;
};
const base = (course, laps) => `${course === 'loam' ? '' : course + '.'}${laps}`;
/** where times are kept: { key, old, label }. `old` holds times from before they were split up; it is only ever read */
export function bestOf({ course, laps, descents, weather, dark }, sky) {
  const air = airOf(weather, sky),
    help = HELP[descents] ? descents : 'free';
  return {
    key: air && `loam.best4.${base(course, laps)}.${help}.${air}${dark ? '.night' : ''}`,
    old: `loam.best3.${base(course, laps)}`,
    label: air && `${dark ? 'night, ' : ''}${air}, ${HELP[help]}`,
  };
}

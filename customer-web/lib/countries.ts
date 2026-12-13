import { getCountries, getCountryCallingCode, type CountryCode } from 'libphonenumber-js';

export type Country = { code: CountryCode; dial: string; flag: string; name: string };

const names = new Intl.DisplayNames(['en'], { type: 'region' });
const flagFor = (code: string) => String.fromCodePoint(...code.toUpperCase().split('').map(char => 127397 + char.charCodeAt(0)));

// libphonenumber-js supplies the complete supported ISO country/territory list
// and calling codes. Keep Rwanda first as the default, then sort the rest.
export const COUNTRIES: Country[] = getCountries()
  .map(code => ({ code, dial: getCountryCallingCode(code), flag: flagFor(code), name: names.of(code) || code }))
  .sort((a, b) => a.code === 'RW' ? -1 : b.code === 'RW' ? 1 : a.name.localeCompare(b.name));

export const DEFAULT_COUNTRY = COUNTRIES.find(country => country.code === 'RW')!;

// Importing this adds the strings that only the lazy parts show to the default text. Each part that shows one imports it.
import { addDefaultLocale } from './locale.js';
import { LATE_LOCALE } from './localeLate.js';

addDefaultLocale(LATE_LOCALE);

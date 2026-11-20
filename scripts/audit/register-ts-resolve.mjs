/** Registers the .ts-extension resolve hook (see ts-resolve-hooks.mjs). */
import { register } from 'node:module';

register('./ts-resolve-hooks.mjs', import.meta.url);

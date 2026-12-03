import {defineConfig} from 'vitest/config';
export default defineConfig({test:{include:['quality/regressions.test.mjs'],environment:'node'}});

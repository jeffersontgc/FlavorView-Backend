import { registerAs } from '@nestjs/config';

// The Windows launcher picks the newest installed Python; elsewhere the
// interpreter is python3.
const DEFAULT_USD_PYTHON_BIN = process.platform === 'win32' ? 'py' : 'python3';

export const modelProcessingConfig = registerAs('modelProcessing', () => ({
  // Python interpreter with `usd-core` installed (USDZ converter).
  usdPythonBin: process.env.USD_PYTHON_BIN?.trim() || DEFAULT_USD_PYTHON_BIN,
}));

export type ModelProcessingConfig = ReturnType<typeof modelProcessingConfig>;

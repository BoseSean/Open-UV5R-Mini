// The Python and the pi32v2-isa checkout that the Node tests run emu/ with. PYTHON and PI32V2_ISA set them; without
// PYTHON it is `python` on Windows (python.org's installer has no python3) and `python3` elsewhere (most Linux and
// macOS systems have no plain python).
export const PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
export const ISA = process.env.PI32V2_ISA || '../pi32v2-isa';

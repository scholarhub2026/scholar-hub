// `jsonwebtoken` (via buffer-equal-constant-time) still reads Buffer.SlowBuffer,
// which Node 25+ removed. Local test server only — Railway runs an older Node.
const buffer = require('buffer')
if (!buffer.SlowBuffer) buffer.SlowBuffer = buffer.Buffer

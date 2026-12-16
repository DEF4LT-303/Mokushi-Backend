import * as buffer from "buffer";

// Node.js 25+ removed `buffer.SlowBuffer`, which legacy transitive dependencies
// (e.g. `buffer-equal-constant-time` via `jsonwebtoken`) still reference at load time.
const bufferModule = buffer as unknown as Record<string, unknown>;
if (!bufferModule.SlowBuffer) {
  bufferModule.SlowBuffer = buffer.Buffer;
}

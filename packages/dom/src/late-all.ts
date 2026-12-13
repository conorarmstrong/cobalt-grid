// Importing this registers every part of the view before the first paint, so nothing loads later. An adapter that draws synchronously does it, as
// React does. The element leaves it out and takes the parts as it needs them. See `late.ts`.
import './late/blocks.js';
import './late/events.js';
import './late/features.js';
import './late/geometry.js';
import './late/keep-alive.js';
import './late/pinned.js';
import './late/slow.js';
import './late/zoom.js';

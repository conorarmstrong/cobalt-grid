import type { DomEventType } from '../contracts/view.js';
import { createGestureHost } from '../gestures/host.js';
import { createDispatcher, hitFromTarget } from '../events.js';
import { late } from '../late.js';

/** The events the view listens for when it is asked to listen. The names of the clipboard events are here, out of the first load. */
const EVENT_TYPES: DomEventType[] = ['keydown', 'copy', 'cut', 'paste', 'pointerdown', 'mousedown', 'mouseover', 'mouseout', 'click', 'dblclick', 'contextmenu', 'dragstart', 'dragover', 'drop', 'focusin', 'focusout', 'wheel'];

/** The dispatcher of the view's events, and the hit test of an event target */
export const events = { createDispatcher, createGestureHost, hitFromTarget, EVENT_TYPES };
export type EventsPath = typeof events;

late.events = events;

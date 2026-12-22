/** Trackpad pinch arrives as a wheel event with ctrlKey; a plain wheel should scroll the page. */
export function landingGlobeWheelZooms(event: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return event.ctrlKey || event.metaKey;
}

// Laeuft auf maps.apple.com, wenn Karten ohne bestimmten Ort geoeffnet wurde: drueckt dort einmal „Aktuellen Standort anzeigen“.
// Wer vorher selbst etwas antippt, behaelt seine Ansicht.
(() => {
  if (location.hostname !== 'maps.apple.com' || window.__cloudDeckLocate) return;
  window.__cloudDeckLocate = 'wartet';
  const end = Date.now() + 15000, stop = () => { if (window.__cloudDeckLocate === 'wartet') window.__cloudDeckLocate = 'abgebrochen'; };
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, stop, { capture: true, once: true });
  const look = () => {
    if (window.__cloudDeckLocate !== 'wartet') return;
    const button = document.querySelector('button.mw-user-location-control');
    if (button && !button.disabled) { window.__cloudDeckLocate = 'gedrueckt'; button.click(); } else if (Date.now() < end) setTimeout(look, 200);
  };
  look();
})();

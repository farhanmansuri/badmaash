import './style.css';
import { ArpitCityEngine } from './game/engine.js';

const engine = new ArpitCityEngine();
engine.init();

window.__ARPIT_CITY__ = engine;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

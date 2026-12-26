import './style.css';
import { ArpitCityEngine } from './game/engine.js';

const engine = new ArpitCityEngine();
engine.init();

window.__ARPIT_CITY__ = engine;

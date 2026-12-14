// Settings from the control panel. Shared on purpose: the panel writes them and the simulation reads them.
export const settings = {
  speed: 2.4, // m/s, about what a real loop sorter runs at
  /** @type {import('./parcels.js').DestChoice} chute for new parcels, or R for random */
  dest: 'R',
  auto: false, // auto-feed on
  rate: 10, // auto-feed parcels per minute
  robotPace: 1, // robot arm speed factor; the game speeds it up for the evening rush
  loop: 1, // the loop's share of speed: 0 while a tray jam has stopped it (the infeed belt keeps running)
};

// The orrery's arithmetic, with no canvas and no React in it, so the orbital
// mechanics can be tested on their own. Distances are in units of the drawing
// radius; times are in seconds.

export const TAU = Math.PI * 2;

// Seconds for one orbit at a = 1. The ratios between the six periods are the
// real ones; only this overall scale is compressed, or the outer project would
// take a year to come round.
export const TREF = 46;

export const PROJECTS = [
  {
    key: "mining",
    name: "Asteroid Mining Simulator",
    short: "Asteroid",
    stack: "Rust · WebAssembly · Three.js · NASA JPL",
    blurb:
      "A physics engine written in Rust, compiled to WebAssembly and run entirely in the browser with no backend. Pick a real near-Earth asteroid and a real spacecraft, and it flies the mission you plan in 3D, with comm delay scaled to the actual distance.",
    route: "/mining",
    external: false,
    a: 0.27, e: 0.05, w: 0.6, M0: 0.0,
    size: 7.6, col: [217, 189, 134], ring: true, featured: true,
  },
  {
    key: "crossing",
    name: "Crossing",
    short: "Crossing",
    stack: "Three.js · A* over space-time",
    blurb:
      "Race a search algorithm across nine lanes of traffic. It plans the whole crossing before it moves; you have to improvise. The traffic is a closed-form function of the clock, which is what makes planning the entire route as cheap as looking at the next second.",
    route: "/crossing",
    external: false,
    a: 0.385, e: 0.16, w: 2.4, M0: 2.1,
    size: 4.6, col: [184, 199, 176],
  },
  {
    key: "robotaxi",
    name: "RoboTaxi Fleet Monitor",
    short: "RoboTaxi",
    stack: "React · Leaflet · Real-time simulation",
    blurb:
      "A live operations dashboard for a simulated fleet of twenty autonomous cabs across Los Angeles. Track each vehicle, its passengers, battery and dispatch status, updated live on an interactive map.",
    route: "/robotaxi",
    external: false,
    a: 0.555, e: 0.08, w: 4.3, M0: 4.4,
    size: 5.8, col: [157, 180, 205],
  },
  {
    key: "bizwatch",
    name: "BizWatch Connect",
    short: "BizWatch",
    stack: "React · React Native / Expo · Firebase",
    blurb:
      "An alert and messaging network connecting local businesses, built as a web app with a companion React Native mobile app. Discord-style group channels, direct messaging, and a map for finding nearby businesses on the network.",
    route: "https://bizwatch.app/",
    external: true,
    a: 0.69, e: 0.13, w: 0.2, M0: 1.1,
    size: 5.4, col: [207, 168, 148],
  },
  {
    key: "tesla",
    name: "Tesla Car UI",
    short: "Tesla",
    stack: "React · Spotify API",
    blurb:
      "A Tesla-inspired car dashboard with real Spotify integration, so the music controls genuinely control your music. Climate, navigation and vehicle settings all live in the same automotive interface.",
    route: "/tesla",
    external: false,
    a: 0.825, e: 0.19, w: 5.6, M0: 3.3,
    size: 4.9, col: [200, 195, 180],
  },
  {
    key: "debt",
    name: "Debt Settlement Tracker",
    short: "Debt",
    stack: "React · TypeScript · Laravel · Go · MySQL",
    blurb:
      "An internal tool for tracking clients through a debt settlement program, deliberately split into three services: a React dashboard, a PHP/Laravel API over MySQL, and a Go microservice that calculates the payoff schedule. The demo runs the real Go service.",
    route: "/debt-tracker/",
    external: false,
    a: 0.95, e: 0.10, w: 3.1, M0: 5.2,
    size: 5.2, col: [171, 159, 190],
  },
].map((p) => ({ ...p, P: TREF * Math.pow(p.a, 1.5) }));

// A comet on a long, steep orbit. It dives inside the inner project and then
// leaves the frame entirely, which is what a real one does.
export const COMET = {
  a: 1.22, e: 0.82, w: 2.0, M0: 0.9,
  P: TREF * Math.pow(1.22, 1.5),
};

// A thin dust belt in the gap between the second and third orbits.
export function makeBelt(count = 300, seed = 20250321) {
  let s = seed >>> 0;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = 0.465 + (0.495 - 0.465) * Math.pow(rnd(), 0.7);
    out.push({
      a,
      e: rnd() * 0.025,
      w: rnd() * TAU,
      M0: rnd() * TAU,
      P: TREF * Math.pow(a, 1.5),
      s: 0.5 + rnd() * 0.9,
      al: 0.2 + rnd() * 0.5,
    });
  }
  return out;
}

// Kepler's equation, M = E - e sin E, solved by Newton's method. Four passes is
// well past convergence for the eccentricities here; the first guess is the
// standard one and is already close for small e.
export function kepler(M, e) {
  const m = ((M % TAU) + TAU) % TAU;
  let E = m + e * Math.sin(m);
  for (let i = 0; i < 4; i++) {
    const d = 1 - e * Math.cos(E);
    E -= (E - e * Math.sin(E) - m) / (d || 1e-6);
  }
  return E;
}

// Position in the orbital plane. X runs screen-right; Y runs toward the viewer,
// so the tilt squashes Y on screen and the sign of Y decides front from back.
export function place(b, t) {
  const E = kepler(b.M0 + (TAU * t) / b.P, b.e);
  const px = b.a * (Math.cos(E) - b.e);
  const py = b.a * Math.sqrt(1 - b.e * b.e) * Math.sin(E);
  const cw = Math.cos(b.w);
  const sw = Math.sin(b.w);
  return {
    X: px * cw - py * sw,
    Y: px * sw + py * cw,
    r: Math.hypot(px, py),
  };
}

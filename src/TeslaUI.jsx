import { useState, useEffect, useCallback, useRef } from "react";
import "./TeslaUI.css";
import SpotifyPanel from "./SpotifyPanel";
import TeslaModel3D from "./TeslaModel3D";
import { CAR_KEYS, summary } from "./tesla/cars.mjs";
import * as I from "./tesla/Icons";
import {
  ControlsPanel, ClimatePanel, EnergyApp, PhoneApp, CalendarApp, CameraApp, ToyboxApp,
} from "./tesla/Panels";
import DriveView from "./tesla/DriveView";
import {
  measure, measureSteps, positionAt, pathAhead, nextManoeuvre, remainingDuration,
  manoeuvreText, manoeuvreSide, sayDistance, sayDuration, arrivalTime,
} from "./tesla/nav.mjs";

const CLIENT_ID = "235a98443cd04cc88e4cbe64c9badd7f";
const REDIRECT_URI = "https://jacobbarnett.dev/callback";
const SCOPES = [
  "streaming",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
  "user-read-email",
  "user-read-private",
  "user-library-read",
  "playlist-read-private",
  "playlist-read-collaborative",
].join(" ");

function generateCodeVerifier() {
  const array = new Uint8Array(32);
  window.crypto.getRandomValues(array);
  return btoa(String.fromCharCode(...array)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}
async function generateCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await window.crypto.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}
async function loginWithSpotify() {
  const verifier = generateCodeVerifier();
  const challenge = await generateCodeChallenge(verifier);
  localStorage.setItem("spotify_verifier", verifier);
  localStorage.setItem("spotify_post_login_panel", "music");
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    code_challenge_method: "S256",
    code_challenge: challenge,
  });
  window.location.href = `https://accounts.spotify.com/authorize?${params}`;
}
async function exchangeToken(code) {
  const verifier = localStorage.getItem("spotify_verifier");
  if (!verifier) return null;
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }),
  });
  const data = await res.json();
  if (data.access_token) {
    localStorage.setItem("spotify_token", data.access_token);
    localStorage.setItem("spotify_expires", Date.now() + data.expires_in * 1000);
    localStorage.removeItem("spotify_verifier");
    return data.access_token;
  }
  return null;
}
async function spotifyFetch(endpoint, options = {}) {
  const token = localStorage.getItem("spotify_token");
  if (!token) return null;
  const res = await fetch(`https://api.spotify.com/v1${endpoint}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...options.headers },
  });
  if (res.status === 204 || res.status === 202) return {};
  if (!res.ok) return null;
  try { return await res.json(); } catch { return {}; }
}

/**
 * Whether the machine itself is set to a dark theme.
 *
 * The car's Auto follows its light sensor. A browser has no light sensor,
 * and the nearest honest equivalent is the setting the person has already
 * made about exactly this question.
 */
function usePrefersDark() {
  const [dark, setDark] = useState(
    () => typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false,
  );
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = (e) => setDark(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return dark;
}

function useClock() {
  const [time, setTime] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return time;
}

function waitForSize(el, maxMs = 3000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (el && el.clientWidth > 0 && el.clientHeight > 0) resolve();
      else if (Date.now() - start > maxMs) reject(new Error("no size"));
      else requestAnimationFrame(check);
    };
    check();
  });
}

/* ───────────────────────────── the map ─────────────────────────────── */

// OpenStreetMap's own tiles, which need no key. The previous provider began
// returning "API KEY REQUIRED" stamped onto every tile, which is what the
// map had become. Esri's imagery is the satellite layer behind the globe
// button, also keyless.
const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIB = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const SAT_ATTRIB = "Imagery &copy; Esri";

/** Where the car starts. Fullerton, because that is where Jacob is. */
export const HOME = [33.8868, -117.8878];

function MainMap({ route, car, follow, satellite, rainbow, onReady }) {
  const mapRef = useRef(null);
  const api = useRef({});
  const layers = useRef({});
  const booted = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      if (!window.L) {
        await new Promise((resolve) => {
          const css = document.createElement("link");
          css.rel = "stylesheet";
          css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
          document.head.appendChild(css);
          const sc = document.createElement("script");
          sc.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
          sc.onload = resolve;
          sc.onerror = resolve;
          document.head.appendChild(sc);
        });
      }
      if (cancelled || !window.L || !mapRef.current) return;
      try { await waitForSize(mapRef.current); } catch { return; }
      if (cancelled || booted.current) return;
      booted.current = true;

      const L = window.L;
      const map = L.map(mapRef.current, {
        center: HOME,
        zoom: 14,
        zoomControl: false,
        attributionControl: true,
        zoomAnimation: false,
        fadeAnimation: false,
      });
      map.attributionControl.setPrefix("");
      const base = L.tileLayer(TILES, { maxZoom: 19, className: "tesla-tiles", attribution: ATTRIB }).addTo(map);

      const puck = L.marker(HOME, {
        icon: L.divIcon({
          className: "",
          html: '<div class="tesla-puck"><span></span></div>',
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        }),
        zIndexOffset: 1000,
        interactive: false,
      }).addTo(map);

      layers.current = { L, map, base, sat: null, puck, casing: null, line: null, flag: null, pins: [] };

      api.current = {
        zoomIn: () => map.zoomIn(),
        zoomOut: () => map.zoomOut(),
        recentre: () => map.setView(layers.current.puck.getLatLng(), Math.max(map.getZoom(), 15)),
        dropPin: () => {
          const m = L.marker(map.getCenter(), {
            icon: L.divIcon({ className: "", html: '<div class="tesla-pin"></div>', iconSize: [16, 16], iconAnchor: [8, 14] }),
          }).addTo(map);
          layers.current.pins.push(m);
        },
        clearPins: () => {
          layers.current.pins.forEach((m) => map.removeLayer(m));
          layers.current.pins = [];
        },
      };
      if (onReady) onReady(api.current);
    };
    boot();
    return () => {
      cancelled = true;
      if (layers.current.map) {
        layers.current.map.remove();
        layers.current = {};
        booted.current = false;
      }
    };
    // onReady is handed out once; re-running this would tear down the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* the satellite layer */
  useEffect(() => {
    const l = layers.current;
    if (!l.map) return;
    if (satellite && !l.sat) {
      l.sat = l.L.tileLayer(SAT, { maxZoom: 19, className: "tesla-sat", attribution: SAT_ATTRIB }).addTo(l.map);
      l.map.removeLayer(l.base);
    } else if (!satellite && l.sat) {
      l.map.addLayer(l.base);
      l.map.removeLayer(l.sat);
      l.sat = null;
    }
  }, [satellite]);

  /* the route */
  useEffect(() => {
    const l = layers.current;
    if (!l.map) return;
    for (const key of ["casing", "line", "flag"]) {
      if (l[key]) { l.map.removeLayer(l[key]); l[key] = null; }
    }
    if (!route) return;
    // Two polylines, a dark casing under a blue line, which is how every
    // navigation app draws a route and the only reason it stays readable
    // over a road that happens to be the same colour.
    l.casing = l.L.polyline(route.points, {
      color: "#1b2f66", weight: 11, opacity: 0.55, lineCap: "round", lineJoin: "round",
    }).addTo(l.map);
    l.line = l.L.polyline(route.points, {
      color: "#3e6ae1", weight: 6, opacity: 1, lineCap: "round", lineJoin: "round",
    }).addTo(l.map);
    l.flag = l.L.marker(route.points[route.points.length - 1], {
      icon: l.L.divIcon({ className: "", html: '<div class="tesla-dest"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
      interactive: false,
    }).addTo(l.map);
    l.map.fitBounds(l.line.getBounds(), { padding: [80, 80] });
  }, [route]);

  /* the car */
  useEffect(() => {
    const l = layers.current;
    if (!l.map || !car) return;
    l.puck.setLatLng([car.lat, car.lon]);
    const el = l.puck.getElement();
    const arrow = el && el.firstChild;
    if (arrow) arrow.style.transform = `rotate(${car.heading}deg)`;
    if (follow) l.map.setView([car.lat, car.lon], Math.max(l.map.getZoom(), 16), { animate: false });
  }, [car, follow]);

  return <div ref={mapRef} className={"tesla-map" + (rainbow ? " rainbow" : "")} />;
}

/* ──────────────────────── finding a destination ────────────────────── */

async function geocode(query) {
  const r = await fetch(
    `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`,
  );
  const hits = await r.json();
  if (!hits || !hits.length) return null;
  return { lat: Number(hits[0].lat), lon: Number(hits[0].lon), name: hits[0].display_name };
}

/**
 * A real route over real roads, from OSRM's public server.
 *
 * A straight line between two points is what the map drew before, and it
 * goes through buildings. This comes back with the road geometry, the
 * per-step durations the time remaining is built from, and the turn-by-turn
 * the banner reads out.
 */
async function fetchRoute(from, to) {
  const url = `https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${to.lon},${to.lat}`
    + "?overview=full&geometries=geojson&steps=true";
  const r = await fetch(url);
  const data = await r.json();
  if (data.code !== "Ok" || !data.routes || !data.routes.length) return null;
  const leg = data.routes[0];
  const points = leg.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
  return {
    name: to.name,
    label: to.label || to.name.split(",")[0],
    points,
    measured: measure(points),
    steps: measureSteps(leg.legs[0].steps),
    distance: leg.distance,
    duration: leg.duration,
  };
}

/* ──────────────────────────── the screen ───────────────────────────── */

const INITIAL_CAR = {
  locked: true, frunk: false, trunk: false, chargePort: false, glovebox: false,
  mirrorsFolded: false, wipers: 0, wheelHeat: false, sentry: true,
  dogMode: false, campMode: false, cabinLights: false, hazards: false,
  headlights: "auto", highBeam: false, fog: false, cabinLightMode: "auto",
  ambient: true, puddle: true,
  walkAwayLock: true, unlockOnPark: false, childLocks: true, pinToDrive: false,
  brightness: 80, displayMode: "day", touchSounds: true, cleanScreen: false,
  units: "mi", energyUnits: "range",
  accel: "standard", steering: "standard", stopMode: "hold", slipStart: false, towMode: false,
  autosteer: true, nav0nAp: true, autoLane: true, summon: false,
  laneDeparture: "assist", fcw: "medium", speedOffset: 4,
  onlineRouting: true, avoidTolls: false, avoidFerries: true, tripPlanner: true, navVolume: 60,
  dashcam: true, speedWarn: "display", joeMode: false, carWash: false, updating: false,
  driverTemp: 70, passengerTemp: 70, autoClimate: true, ac: true, heat: false,
  recirc: false, defrostFront: false, defrostRear: false, fan: 4,
  seatDriver: 0, seatPassenger: 0,
  range: 247, rainbow: false,
};

const APPS = [
  { id: "energy", label: "Energy", icon: I.EnergyIcon },
  { id: "camera", label: "Camera", icon: I.CameraIcon },
  { id: "media", label: "Media", icon: I.MediaIcon },
  { id: "phone", label: "Phone", icon: I.PhoneIcon },
  { id: "calendar", label: "Calendar", icon: I.CalendarIcon },
  { id: "toybox", label: "Toybox", icon: I.ToyboxIcon },
];

const FAVOURITES = [
  { label: "Home", query: "Fullerton, California", icon: I.HomeIcon },
  { label: "Work", query: "Irvine, California", icon: I.WorkIcon },
];

/** How much faster than life the drive plays out. */
const RATES = [1, 4, 12];

const TURN_ICON = { left: I.TurnLeftIcon, right: I.TurnRightIcon, uturn: I.UturnIcon, straight: I.StraightIcon };

export default function TeslaUI() {
  const time = useClock();
  const [car, setCar] = useState(INITIAL_CAR);
  const set = useCallback((k, v) => setCar((c) => ({ ...c, [k]: v })), []);
  const toggle = useCallback((k) => setCar((c) => ({ ...c, [k]: !c[k] })), []);

  const [gear, setGear] = useState("P");
  const [volume, setVolume] = useState(38);
  const [showVolume, setShowVolume] = useState(false);
  const [openPanel, setOpenPanel] = useState(null);     // controls | climate | spotify
  const [card, setCard] = useState("car");              // what the left column shows
  const [satellite, setSatellite] = useState(false);
  const [odometer] = useState(14328);

  // Which car the screen is showing. Remembered, because picking your own car
  // again on every visit is not something a car makes you do.
  const [model, setModel] = useState(() => {
    try {
      const saved = localStorage.getItem("tesla_model");
      return CAR_KEYS.includes(saved) ? saved : "model3";
    } catch {
      return "model3";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("tesla_model", model);
    } catch {
      /* a private window has no storage; the picker still works for this visit */
    }
  }, [model]);

  /* ---- navigation ---- */
  const [navInput, setNavInput] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [navError, setNavError] = useState("");
  const [route, setRoute] = useState(null);
  const [progress, setProgress] = useState(0);
  const [driving, setDriving] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [rate, setRate] = useState(4);
  const [recents, setRecents] = useState([
    { label: "Brea Mall", query: "Brea Mall, Brea, California" },
    { label: "Disneyland", query: "Disneyland, Anaheim, California" },
    { label: "LAX", query: "Los Angeles International Airport" },
  ]);
  const mapApi = useRef(null);
  const speedRef = useRef(0);
  const [speed, setSpeed] = useState(0);

  const prefersDark = usePrefersDark();
  const dayMode = car.displayMode === "auto" ? !prefersDark : car.displayMode === "day";
  const batteryPct = 87;

  /* ---- spotify ---- */
  const [token, setToken] = useState(() => localStorage.getItem("spotify_token"));
  const [authLoading, setAuthLoading] = useState(false);
  const [nowPlaying, setNowPlaying] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("code");
    if (!code) return;
    setAuthLoading(true);
    exchangeToken(code).then((t) => {
      if (t) setToken(t);
      setAuthLoading(false);
      window.history.replaceState({}, "", "/tesla");
    });
  }, []);

  const pollPlayback = useCallback(async () => {
    if (!token) return;
    const data = await spotifyFetch("/me/player");
    if (data && data.item) {
      setNowPlaying(data.item);
      setIsPlaying(Boolean(data.is_playing));
    }
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;
    pollPlayback();
    const t = setInterval(pollPlayback, 4000);
    return () => clearInterval(t);
  }, [token, pollPlayback]);

  const transport = async (what) => {
    if (!token) return;
    if (what === "toggle") {
      await spotifyFetch(isPlaying ? "/me/player/pause" : "/me/player/play", { method: "PUT" });
      setIsPlaying(!isPlaying);
    } else {
      await spotifyFetch(`/me/player/${what}`, { method: "POST" });
    }
    setTimeout(pollPlayback, 420);
  };

  const logout = () => {
    localStorage.removeItem("spotify_token");
    localStorage.removeItem("spotify_expires");
    setToken(null);
    setNowPlaying(null);
  };

  /* ---- planning a trip ---- */
  const startNav = useCallback(async (query, label) => {
    setSearching(true);
    setNavError("");
    try {
      const to = await geocode(query);
      if (!to) { setNavError("Nothing found by that name."); return; }
      const r = await fetchRoute(HOME, { ...to, label: label || query.split(",")[0] });
      if (!r) { setNavError("No road route to there."); return; }
      setRoute(r);
      setProgress(0);
      setArrived(false);
      setDriving(true);
      setGear("D");
      setCard("car");
      setNavInput("");
      setSearchOpen(false);
      setRecents((list) => [
        { label: r.label, query },
        ...list.filter((x) => x.query !== query),
      ].slice(0, 5));
    } catch {
      setNavError("Could not reach the routing service.");
    } finally {
      setSearching(false);
    }
  }, []);

  const cancelNav = useCallback(() => {
    setRoute(null);
    setDriving(false);
    setArrived(false);
    setProgress(0);
    setGear("P");
    speedRef.current = 0;
    setSpeed(0);
  }, []);

  /* ---- driving the route ----
     Speed comes from the step the car is on, because OSRM gives a duration
     per step and the ratio of the two is what that stretch of road is worth.
     A single average would take the motorway at car-park speed and the car
     park at motorway speed. */
  useEffect(() => {
    if (!driving || !route) return undefined;
    let raf = 0;
    let last = performance.now();
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      setProgress((p) => {
        const step = nextManoeuvre(route.steps, p);
        const want = step && step.duration > 0
          ? Math.max(3, Math.min(40, step.distance / step.duration))
          : 13;
        speedRef.current += (want - speedRef.current) * Math.min(1, dt * 1.6);
        const next = p + speedRef.current * dt * rate;
        if (next >= route.measured.total) {
          setDriving(false);
          setArrived(true);
          setGear("P");
          speedRef.current = 0;
          return route.measured.total;
        }
        return next;
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [driving, route, rate]);

  /* The speedometer is sampled off the drive rather than set by it, so the
     needle updates a few times a second instead of sixty. */
  useEffect(() => {
    const t = setInterval(() => setSpeed(Math.round(speedRef.current * 2.2369)), 220);
    return () => clearInterval(t);
  }, []);

  /* ---- what the route means right now ---- */
  const here = route ? positionAt(route.measured, progress) : null;
  const ahead = route ? pathAhead(route.measured, progress, 130, 30) : null;
  const step = route ? nextManoeuvre(route.steps, progress) : null;
  const left = route ? Math.max(0, route.measured.total - progress) : 0;
  const secondsLeft = route ? remainingDuration(route.steps, progress) : 0;
  const words = manoeuvreText(step);
  const TurnIcon = TURN_ICON[manoeuvreSide(step)] || I.StraightIcon;

  /* ---- clean screen blanks the display, as it does in the car ---- */
  useEffect(() => {
    if (!car.cleanScreen) return undefined;
    const t = setTimeout(() => set("cleanScreen", false), 15000);
    return () => clearTimeout(t);
  }, [car.cleanScreen, set]);

  const onSearch = (e) => {
    e.preventDefault();
    const q = navInput.trim();
    if (q) startNav(q);
  };

  const pickApp = (id) => setCard((c) => (c === id ? "car" : id));

  const fmtTime = (d) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

  if (car.cleanScreen) {
    return (
      <div className="tesla-clean" onClick={() => set("cleanScreen", false)}>
        <span>Screen is off for cleaning. Tap to cancel.</span>
      </div>
    );
  }

  return (
    <div
      className={"tesla" + (dayMode ? "" : " night") + (car.rainbow ? " rainbow" : "")}
      style={{ "--screen-dim": 0.35 + (car.brightness / 100) * 0.65 }}
    >
      {/* ── the gear rail, on the far left edge as it is in the car ── */}
      <div className="tgearrail" role="group" aria-label="Gear selector">
        <button type="button" className={"tgr-b" + (gear === "R" ? " on" : "")}
          onClick={() => setGear("R")} aria-pressed={gear === "R"} aria-label="Reverse">
          <I.ArrowUpIcon size={20} />
        </button>
        <span className="tgr-dots" aria-hidden="true" />
        <button type="button" className={"tgr-b" + (gear === "N" ? " on" : "")}
          onClick={() => setGear("N")} aria-pressed={gear === "N"} aria-label="Neutral">
          <I.CarIcon size={21} />
        </button>
        <span className="tgr-dots" aria-hidden="true" />
        <button type="button" className={"tgr-b" + (gear === "P" ? " on" : "")}
          onClick={() => setGear("P")} aria-pressed={gear === "P"} aria-label="Park">
          <span className="tgr-p"><b>P</b><i>HOLD</i></span>
        </button>
        <span className="tgr-dots" aria-hidden="true" />
        <button type="button" className={"tgr-b" + (gear === "D" ? " on" : "")}
          onClick={() => setGear("D")} aria-pressed={gear === "D"} aria-label="Drive">
          <I.ArrowDownIcon size={20} />
        </button>
      </div>

      {/* ── left column ── */}
      <div className="tesla-left">
        <div className="tleft-top">
          <div className="tbattery">
            <span className="tbat-pct">{batteryPct}%</span>
            <div className="tbat-glyph">
              <span className="tbat-fill" style={{ width: `${batteryPct}%` }} />
            </div>
            <span className="tbat-range">
              {car.energyUnits === "range" ? `${car.range} mi` : `${batteryPct}%`}
            </span>
          </div>
        </div>

        <div className={"tcard-area" + (card === "car" ? " is-car" : "")}>
          {card === "car" && (
            <div className={"tcar" + (driving ? " driving" : "")}>
              {driving ? (
                <DriveView
                  path={ahead}
                  speed={speed}
                  dayMode={dayMode}
                  moving
                  label={route ? `${route.label} · ${sayDistance(left, car.units)} to go` : null}
                />
              ) : (
                <div className="tcar-3d"><TeslaModel3D dayMode={dayMode} model={model} /></div>
              )}

              <div className="tcar-speed">
                <span className="tcar-mph">{speed}</span>
                <span className="tcar-unit">MPH</span>
              </div>

              {!driving && (
                <div className="tcar-labels">
                  <button type="button" className={"tcar-tag frunk" + (car.frunk ? " on" : "")}
                    onClick={() => toggle("frunk")}>
                    <small>{car.frunk ? "Close" : "Open"}</small>Frunk
                  </button>
                  <button type="button" className={"tcar-tag trunk" + (car.trunk ? " on" : "")}
                    onClick={() => toggle("trunk")}>
                    <small>{car.trunk ? "Close" : "Open"}</small>Trunk
                  </button>
                </div>
              )}

              {!driving && (
                <div className="tcar-pick">
                  <div className="tcar-pick-row" role="group" aria-label="Vehicle">
                    {CAR_KEYS.map((k) => (
                      <button
                        key={k}
                        type="button"
                        className={"tcar-pick-b" + (model === k ? " on" : "")}
                        aria-pressed={model === k}
                        onClick={() => setModel(k)}
                      >
                        {summary(k).name}
                      </button>
                    ))}
                  </div>
                  <span className="tcar-pick-note">
                    {summary(model).paint} &middot; {summary(model).wheel}
                  </span>
                </div>
              )}

              <button
                type="button"
                className={"tcar-lock" + (car.locked ? "" : " open")}
                onClick={() => toggle("locked")}
                aria-label={car.locked ? "Unlock" : "Lock"}
              >
                {car.locked ? <I.LockIcon size={18} /> : <I.UnlockIcon size={18} />}
              </button>
            </div>
          )}

          {card === "media" && (
            <div className="tmedia">
              {token ? (
                <>
                  <div className="tmedia-art">
                    {nowPlaying?.album?.images?.[0]?.url
                      ? <img src={nowPlaying.album.images[0].url} alt="" />
                      : <I.MediaIcon size={28} />}
                  </div>
                  <div className="tmedia-meta">
                    <span className="tmedia-title">{nowPlaying?.name || "Nothing playing"}</span>
                    <span className="tmedia-artist">
                      {nowPlaying?.artists?.map((a) => a.name).join(", ") || "Start something on Spotify"}
                    </span>
                  </div>
                  <div className="tmedia-ctl">
                    <button type="button" onClick={() => transport("previous")} aria-label="Previous"><I.PrevIcon size={22} /></button>
                    <button type="button" className="big" onClick={() => transport("toggle")} aria-label={isPlaying ? "Pause" : "Play"}>
                      {isPlaying ? <I.PauseIcon size={24} /> : <I.PlayIcon size={24} />}
                    </button>
                    <button type="button" onClick={() => transport("next")} aria-label="Next"><I.NextIcon size={22} /></button>
                  </div>
                  <button type="button" className="tmedia-more" onClick={() => setOpenPanel("spotify")}>
                    Browse library <I.ChevronIcon size={14} />
                  </button>
                </>
              ) : (
                <button type="button" className="tmedia-connect" onClick={loginWithSpotify} disabled={authLoading}>
                  <I.MediaIcon size={26} />
                  <span>{authLoading ? "Connecting…" : "Connect Spotify"}</span>
                  <small>Real account, real playback control</small>
                </button>
              )}
            </div>
          )}

          {card === "energy" && <EnergyApp car={car} />}
          {card === "phone" && <PhoneApp />}
          {card === "calendar" && <CalendarApp />}
          {card === "camera" && <CameraApp car={car} />}
          {card === "toybox" && <ToyboxApp car={car} set={set} />}
        </div>

        <button type="button" className="tmediabar" onClick={() => pickApp("media")}>
          {nowPlaying?.album?.images?.[0]?.url
            ? <img src={nowPlaying.album.images[0].url} alt="" />
            : <I.MediaIcon size={18} />}
          <span className="tmediabar-txt">
            {nowPlaying
              ? <>
                  <b>{nowPlaying.name}</b>
                  <span>{nowPlaying.artists?.map((a) => a.name).join(", ")}</span>
                </>
              : <b>Choose Media Source</b>}
          </span>
          <I.ChevronIcon size={14} style={{ transform: "rotate(-90deg)" }} />
        </button>
      </div>

      {/* ── the map, and everything floating over it ── */}
      <div className="tesla-mapwrap">
        <MainMap
          route={route}
          car={here}
          follow={driving}
          satellite={satellite}
          rainbow={car.rainbow}
          onReady={(a) => { mapApi.current = a; }}
        />

        <div className="tmap-chrome">
          <div className="tesla-status">
            <button type="button" className="tst-ic btn" onClick={() => toggle("locked")}
              aria-label={car.locked ? "Unlock" : "Unlock the car"}>
              {car.locked ? <I.LockIcon size={16} /> : <I.UnlockIcon size={16} />}
            </button>
            <button type="button" className="tst-profile"
              onClick={() => setOpenPanel(openPanel === "controls" ? null : "controls")}>
              <I.PersonIcon size={16} />
              <span>Jacob</span>
            </button>
            {car.dashcam ? <I.CameraIcon size={16} className="tst-ic" /> : null}
            {car.sentry ? <I.SentryIcon size={16} className="tst-ic on" /> : null}
            <I.WifiIcon size={15} className="tst-ic" />
            <I.SignalIcon size={15} className="tst-ic" />

            <span className="tst-gap" />
            <span className="tst-time">{fmtTime(time)}</span>
            <span className="tst-gap" />

            <button type="button" className="tst-ic btn"
              onClick={() => set("displayMode", dayMode ? "night" : "day")}
              aria-label={dayMode ? "Switch to night" : "Switch to day"}>
              {dayMode ? <I.SunIcon size={16} /> : <I.MoonIcon size={16} />}
            </button>
            <span className="tst-temp">{car.driverTemp}&deg;F</span>
            <I.AlarmIcon size={15} className="tst-ic" />
            <span className="tst-airbag"><I.AirbagIcon size={15} />Passenger<br />airbag <b>ON</b></span>
          </div>

          {route ? (
            <div className="tturn">
              <span className="tturn-arrow"><TurnIcon size={30} /></span>
              <span className="tturn-text">
                <span className="tturn-dist">
                  {arrived ? "Arrived" : `${sayDistance(step ? step.remaining : 0, car.units)}`}
                </span>
                <span className="tturn-road">
                  {arrived ? route.label : [words.verb, words.road].filter(Boolean).join(" onto ")}
                </span>
              </span>
            </div>
          ) : (
            <form className="tsearch" onSubmit={onSearch}>
              <I.SearchIcon size={17} />
              <input
                value={navInput}
                onChange={(e) => setNavInput(e.target.value)}
                onFocus={() => setSearchOpen(true)}
                // A blur fires before the click that caused it lands, so the
                // list has to outlive the blur by a frame or picking Home
                // closes the list and nothing else.
                onBlur={() => setTimeout(() => setSearchOpen(false), 160)}
                onKeyDown={(e) => { if (e.key === "Escape") setSearchOpen(false); }}
                placeholder={searching ? "Finding a route…" : "Navigate"}
                aria-label="Navigate to"
                disabled={searching}
              />
              {navInput ? (
                <button type="button" className="tsearch-x" onClick={() => setNavInput("")} aria-label="Clear">
                  <I.CloseIcon size={15} />
                </button>
              ) : null}
            </form>
          )}

          {!route && !searching && (searchOpen || navError) ? (
            <div className="tsuggest">
              {navError ? <button type="button" disabled>{navError}</button> : null}
              {FAVOURITES.map((f) => (
                <button key={f.label} type="button" onClick={() => startNav(f.query, f.label)}>
                  <f.icon size={16} />{f.label}
                  <small>{f.query.split(",")[0]}</small>
                </button>
              ))}
              {recents.map((r) => (
                <button key={r.query} type="button" onClick={() => startNav(r.query, r.label)}>
                  <I.ClockIcon size={16} />{r.label}
                </button>
              ))}
            </div>
          ) : null}

          <div className="tmapctl">
            <button type="button" className="tmc" onClick={() => mapApi.current?.recentre()} aria-label="Centre on the car">
              <I.CompassIcon size={19} />
            </button>
            <div className="tmc-group">
              <button type="button" className="tmc" onClick={() => mapApi.current?.zoomIn()} aria-label="Zoom in">
                <I.PlusIcon size={18} />
              </button>
              <button type="button" className="tmc" onClick={() => mapApi.current?.zoomOut()} aria-label="Zoom out">
                <I.MinusIcon size={18} />
              </button>
            </div>
            <button type="button" className={"tmc" + (satellite ? " on" : "")}
              onClick={() => setSatellite((v) => !v)} aria-label="Satellite imagery">
              <I.SatelliteIcon size={19} />
            </button>
            <button type="button" className="tmc" onClick={() => mapApi.current?.dropPin()} aria-label="Drop a pin">
              <I.PinIcon size={19} />
            </button>
            <button type="button" className="tmc" onClick={() => mapApi.current?.clearPins()} aria-label="Clear pins">
              <I.CloseIcon size={18} />
            </button>
          </div>

          {route ? (
            <div className="ttrip">
              <b>{arrived ? "Arrived" : arrivalTime(time, secondsLeft)}</b>
              <span>{sayDuration(secondsLeft)}</span>
              <span>{sayDistance(left, car.units)}</span>
              <button type="button" className="ttrip-x" onClick={() => setRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length])}
                aria-label="Playback speed" title="How fast the drive plays out">
                {rate}&times;
              </button>
              <button type="button" className="ttrip-x" onClick={cancelNav} aria-label="End navigation">
                <I.CloseIcon size={16} />
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* ── bottom dock ── */}
      <div className="tesla-dock">
        <button type="button" className={"tdk" + (openPanel === "controls" ? " on" : "")}
          onClick={() => setOpenPanel(openPanel === "controls" ? null : "controls")} aria-label="Controls">
          <I.CarIcon size={26} />
        </button>

        <div className="tdk-temp">
          <button type="button" onClick={() => set("driverTemp", Math.max(59, car.driverTemp - 1))} aria-label="Driver cooler"><I.MinusIcon size={18} /></button>
          <button type="button" className="tdk-tempval" onClick={() => setOpenPanel(openPanel === "climate" ? null : "climate")}>
            {car.driverTemp}&deg;
          </button>
          <button type="button" onClick={() => set("driverTemp", Math.min(82, car.driverTemp + 1))} aria-label="Driver warmer"><I.PlusIcon size={18} /></button>
        </div>

        <button type="button" className={"tdk tdk-seat" + (car.seatDriver ? " on" : "")}
          onClick={() => set("seatDriver", (car.seatDriver + 1) % 4)} aria-label="Driver seat heater">
          <I.SeatIcon size={23} />
          <span className="tdk-level">{[0, 1, 2].map((i) => <i key={i} className={car.seatDriver > i ? "lit" : ""} />)}</span>
        </button>

        <button type="button" className={"tdk" + (car.defrostFront ? " on" : "")} onClick={() => toggle("defrostFront")} aria-label="Front defrost">
          <I.DefrostFrontIcon size={24} />
        </button>

        <div className="tdk-spacer" />

        <div className="tdk-apps">
          {APPS.map((a) => (
            <button
              key={a.id}
              type="button"
              className={"tdk" + (card === a.id ? " on" : "")}
              onClick={() => pickApp(a.id)}
              aria-label={a.label}
            >
              <a.icon size={23} />
            </button>
          ))}
          <button type="button" className={"tdk" + (openPanel === "climate" ? " on" : "")}
            onClick={() => setOpenPanel(openPanel === "climate" ? null : "climate")} aria-label="Climate">
            <I.FanIcon size={25} />
          </button>
        </div>

        <div className="tdk-spacer" />

        <button type="button" className={"tdk" + (car.defrostRear ? " on" : "")} onClick={() => toggle("defrostRear")} aria-label="Rear defrost">
          <I.DefrostRearIcon size={24} />
        </button>

        <button type="button" className={"tdk tdk-seat" + (car.seatPassenger ? " on" : "")}
          onClick={() => set("seatPassenger", (car.seatPassenger + 1) % 4)} aria-label="Passenger seat heater">
          <I.SeatIcon size={23} />
          <span className="tdk-level">{[0, 1, 2].map((i) => <i key={i} className={car.seatPassenger > i ? "lit" : ""} />)}</span>
        </button>

        <div className="tdk-temp">
          <button type="button" onClick={() => set("passengerTemp", Math.max(59, car.passengerTemp - 1))} aria-label="Passenger cooler"><I.MinusIcon size={18} /></button>
          <button type="button" className="tdk-tempval" onClick={() => setOpenPanel(openPanel === "climate" ? null : "climate")}>
            {car.passengerTemp}&deg;
          </button>
          <button type="button" onClick={() => set("passengerTemp", Math.min(82, car.passengerTemp + 1))} aria-label="Passenger warmer"><I.PlusIcon size={18} /></button>
        </div>

        <div className="tdk-vol">
          <button type="button" className="tdk" onClick={() => setShowVolume((v) => !v)} aria-label="Volume">
            {volume === 0 ? <I.MuteIcon size={24} /> : <I.VolumeIcon size={24} />}
          </button>
          {showVolume ? (
            <input
              className="tdk-volslider"
              type="range" min="0" max="100" value={volume}
              aria-label="Volume level"
              onChange={(e) => setVolume(Number(e.target.value))}
            />
          ) : null}
        </div>

        <a className="tdk-exit" href="/">Portfolio</a>
      </div>

      {/* ── panels ── */}
      {openPanel === "controls" && (
        <ControlsPanel car={car} set={set} toggle={toggle} odometer={odometer} onClose={() => setOpenPanel(null)} />
      )}
      {openPanel === "climate" && (
        <ClimatePanel car={car} set={set} toggle={toggle} onClose={() => setOpenPanel(null)} />
      )}
      {openPanel === "spotify" && (
        <div className="tpanel tpanel-spotify">
          <button type="button" className="tpanel-close" onClick={() => setOpenPanel(null)} aria-label="Close library">
            <I.CloseIcon size={22} />
          </button>
          <SpotifyPanel onDisconnect={logout} dayMode={dayMode} />
        </div>
      )}
    </div>
  );
}

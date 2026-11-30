import { useState, useEffect, useCallback, useRef } from "react";
import "./TeslaUI.css";
import SpotifyPanel from "./SpotifyPanel";
import TeslaModel3D from "./TeslaModel3D";
import * as I from "./tesla/Icons";
import {
  ControlsPanel, ClimatePanel, EnergyApp, PhoneApp, CalendarApp, CameraApp, ToyboxApp,
} from "./tesla/Panels";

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
// map had become. There is no free keyless dark basemap worth having, so the
// night look is a filter over the standard tiles instead.
const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIB = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

function MainMap({ destination, dayMode, rainbow }) {
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const routeRef = useRef(null);
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return undefined;
    let cancelled = false;
    const boot = async () => {
      if (!window.L) {
        await new Promise((resolve) => {
          const css = document.createElement("link");
          css.rel = "stylesheet";
          css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
          document.head.appendChild(css);
          const s = document.createElement("script");
          s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
          s.onload = resolve;
          s.onerror = resolve;
          document.head.appendChild(s);
        });
      }
      if (cancelled || !window.L || !mapRef.current) return;
      try { await waitForSize(mapRef.current); } catch { return; }
      if (cancelled || initialized.current) return;
      initialized.current = true;
      const L = window.L;
      const map = L.map(mapRef.current, {
        center: [33.8868, -117.8878],
        zoom: 14,
        zoomControl: false,
        attributionControl: true,
        zoomAnimation: false,
        fadeAnimation: false,
      });
      map.attributionControl.setPrefix("");
      map.attributionControl.addAttribution(ATTRIB);
      L.tileLayer(TILES, { maxZoom: 19, className: "tesla-tiles" }).addTo(map);
      const arrow = L.divIcon({
        className: "",
        html: '<div class="tesla-puck"><span></span></div>',
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      L.marker([33.8868, -117.8878], { icon: arrow }).addTo(map);
      mapInstanceRef.current = map;
    };
    boot();
    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        initialized.current = false;
      }
    };
  }, []);

  // Route to whatever was typed into Navigate.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !window.L) return;
    const L = window.L;
    if (routeRef.current) { map.removeLayer(routeRef.current); routeRef.current = null; }
    if (!destination) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(destination)}`,
        );
        const hits = await r.json();
        if (cancelled || !hits || !hits.length) return;
        const to = [Number(hits[0].lat), Number(hits[0].lon)];
        const from = [33.8868, -117.8878];
        const line = L.polyline([from, to], {
          color: "#3e6ae1", weight: 6, opacity: 0.95, lineCap: "round",
        }).addTo(map);
        routeRef.current = line;
        map.fitBounds(line.getBounds(), { padding: [90, 90] });
      } catch {
        /* the route is a nicety; the map still works without it */
      }
    })();
    return () => { cancelled = true; };
  }, [destination]);

  return (
    <div
      ref={mapRef}
      className={"tesla-map" + (dayMode ? " day" : "") + (rainbow ? " rainbow" : "")}
    />
  );
}

/* ──────────────────────────── the screen ───────────────────────────── */

const INITIAL_CAR = {
  locked: true, frunk: false, trunk: false, chargePort: false, glovebox: false,
  mirrorsFolded: false, wipers: 0, wheelHeat: false, sentry: true,
  dogMode: false, campMode: false, cabinLights: false, hazards: false,
  headlights: "auto", highBeam: false, fog: false, cabinLightMode: "auto",
  ambient: true, puddle: true,
  walkAwayLock: true, unlockOnPark: false, childLocks: true, pinToDrive: false,
  brightness: 80, displayMode: "night", touchSounds: true, cleanScreen: false,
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
  { id: "media", label: "Media", icon: I.MediaIcon },
  { id: "nav", label: "Navigate", icon: I.NavIcon },
  { id: "phone", label: "Phone", icon: I.PhoneIcon },
  { id: "camera", label: "Camera", icon: I.CameraIcon },
  { id: "energy", label: "Energy", icon: I.EnergyIcon },
  { id: "calendar", label: "Calendar", icon: I.CalendarIcon },
  { id: "toybox", label: "Toybox", icon: I.ToyboxIcon },
];

export default function TeslaUI() {
  const time = useClock();
  const [car, setCar] = useState(INITIAL_CAR);
  const set = useCallback((k, v) => setCar((c) => ({ ...c, [k]: v })), []);
  const toggle = useCallback((k) => setCar((c) => ({ ...c, [k]: !c[k] })), []);

  const [gear, setGear] = useState("P");
  const [speed, setSpeed] = useState(0);
  const [volume, setVolume] = useState(38);
  const [showVolume, setShowVolume] = useState(false);
  const [openPanel, setOpenPanel] = useState(null);     // controls | climate | apps
  const [card, setCard] = useState("media");            // what the left card shows
  const [navInput, setNavInput] = useState("");
  const [destination, setDestination] = useState("");
  const [recents, setRecents] = useState(["Brea Mall Supercharger", "Disneyland Resort"]);
  const [odometer] = useState(14328);

  const dayMode = car.displayMode === "day";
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

  /* ---- driving ---- */
  useEffect(() => {
    if (gear !== "D") { setSpeed(0); return undefined; }
    const t = setInterval(() => {
      setSpeed((s) => {
        const target = car.accel === "chill" ? 34 : 52;
        return Math.round(s + (target - s) * 0.08 + (Math.random() - 0.5) * 2);
      });
    }, 500);
    return () => clearInterval(t);
  }, [gear, car.accel]);

  /* ---- clean screen blanks the display, as it does in the car ---- */
  useEffect(() => {
    if (!car.cleanScreen) return undefined;
    const t = setTimeout(() => set("cleanScreen", false), 15000);
    return () => clearTimeout(t);
  }, [car.cleanScreen, set]);

  const goNav = (e) => {
    e.preventDefault();
    const q = navInput.trim();
    if (!q) return;
    setDestination(q);
    setRecents((r) => [q, ...r.filter((x) => x !== q)].slice(0, 5));
    setNavInput("");
    setOpenPanel(null);
    setCard("nav");
  };

  const fmtTime = (d) =>
    d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

  if (car.cleanScreen) {
    return (
      <div className="tesla-clean" onClick={() => set("cleanScreen", false)}>
        <span>Screen is off for cleaning. Tap to cancel.</span>
      </div>
    );
  }

  return (
    <div
      className={"tesla" + (dayMode ? " day" : "") + (car.rainbow ? " rainbow" : "")}
      style={{ "--screen-dim": 0.35 + (car.brightness / 100) * 0.65 }}
    >
      {/* ── the map fills everything behind the chrome ── */}
      <div className="tesla-mapwrap">
        <MainMap destination={destination} dayMode={dayMode} rainbow={car.rainbow} />
      </div>

      {/* ── status, floating top right ── */}
      <div className="tesla-status">
        {car.sentry ? <I.SentryIcon size={17} className="tst-ic on" /> : null}
        {car.dashcam ? <I.CameraIcon size={17} className="tst-ic" /> : null}
        <I.BluetoothIcon size={16} className="tst-ic" />
        <I.WifiIcon size={16} className="tst-ic" />
        <I.SignalIcon size={16} className="tst-ic" />
        <button type="button" className="tst-ic btn" onClick={() => set("displayMode", dayMode ? "night" : "day")} aria-label="Toggle day and night">
          {dayMode ? <I.MoonIcon size={17} /> : <I.SunIcon size={17} />}
        </button>
        <span className="tst-temp">{car.driverTemp}&deg;F</span>
        <span className="tst-time">{fmtTime(time)}</span>
        <button type="button" className="tst-profile" onClick={() => setOpenPanel(openPanel === "controls" ? null : "controls")}>
          <I.PersonIcon size={17} />
          <span>Jacob</span>
        </button>
      </div>

      {/* ── left column ── */}
      <div className="tesla-left">
        <div className="tleft-top">
          <div className="tgear" role="group" aria-label="Gear selector">
            {["P", "R", "N", "D"].map((g) => (
              <button
                key={g}
                type="button"
                className={"tgear-b" + (gear === g ? " on" : "")}
                onClick={() => setGear(g)}
                aria-pressed={gear === g}
              >
                {g}
              </button>
            ))}
          </div>

          <div className="tcar">
            <div className="tcar-speed">
              <span className="tcar-mph">{speed}</span>
              <span className="tcar-unit">MPH</span>
            </div>
            <div className="tcar-3d"><TeslaModel3D dayMode={dayMode} /></div>
            {car.frunk ? <span className="tcar-flag frunk">Frunk open</span> : null}
            {car.trunk ? <span className="tcar-flag trunk">Trunk open</span> : null}
            {car.chargePort ? <span className="tcar-flag port">Charge port open</span> : null}
            <button
              type="button"
              className={"tcar-lock" + (car.locked ? "" : " open")}
              onClick={() => toggle("locked")}
              aria-label={car.locked ? "Unlock" : "Lock"}
            >
              {car.locked ? <I.LockIcon size={18} /> : <I.UnlockIcon size={18} />}
            </button>
          </div>

          <div className="tbattery">
            <div className="tbat-glyph">
              <span className="tbat-fill" style={{ width: `${batteryPct}%` }} />
            </div>
            <span className="tbat-pct">{batteryPct}%</span>
            <span className="tbat-range">
              {car.energyUnits === "range" ? `${car.range} mi` : `${batteryPct}%`}
            </span>
          </div>
        </div>

        {/* the docked card */}
        <div className="tcard-area">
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

          {card === "nav" && (
            <div className="tnav">
              <form className="tnav-search" onSubmit={goNav}>
                <I.SearchIcon size={18} />
                <input
                  value={navInput}
                  onChange={(e) => setNavInput(e.target.value)}
                  placeholder="Where to?"
                  aria-label="Navigate to"
                />
              </form>
              <div className="tnav-quick">
                <button type="button" onClick={() => setDestination("Fullerton, California")}><I.HomeIcon size={18} /> Home</button>
                <button type="button" onClick={() => setDestination("Irvine, California")}><I.WorkIcon size={18} /> Work</button>
              </div>
              <ul className="tnav-recents">
                {recents.map((r) => (
                  <li key={r}>
                    <button type="button" onClick={() => setDestination(r)}>
                      <I.NavIcon size={15} /><span>{r}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {destination ? (
                <div className="tnav-active">
                  <span className="tnav-dest">{destination}</span>
                  <button type="button" onClick={() => setDestination("")}>Cancel</button>
                </div>
              ) : null}
            </div>
          )}

          {card === "energy" && <EnergyApp car={car} />}
          {card === "phone" && <PhoneApp />}
          {card === "calendar" && <CalendarApp />}
          {card === "camera" && <CameraApp car={car} />}
          {card === "toybox" && <ToyboxApp car={car} set={set} />}
        </div>
      </div>

      {/* ── bottom dock ── */}
      <div className="tesla-dock">
        <button type="button" className={"tdk" + (openPanel === "controls" ? " on" : "")}
          onClick={() => setOpenPanel(openPanel === "controls" ? null : "controls")} aria-label="Controls">
          <I.CarIcon size={26} />
        </button>

        <button type="button" className={"tdk" + (car.defrostFront ? " on" : "")} onClick={() => toggle("defrostFront")} aria-label="Front defrost">
          <I.DefrostFrontIcon size={24} />
        </button>
        <button type="button" className={"tdk" + (car.defrostRear ? " on" : "")} onClick={() => toggle("defrostRear")} aria-label="Rear defrost">
          <I.DefrostRearIcon size={24} />
        </button>

        <div className="tdk-sep" />

        <button type="button" className={"tdk tdk-seat" + (car.seatDriver ? " on" : "")}
          onClick={() => set("seatDriver", (car.seatDriver + 1) % 4)} aria-label="Driver seat heater">
          <I.SeatIcon size={23} />
          <span className="tdk-level">{[0, 1, 2].map((i) => <i key={i} className={car.seatDriver > i ? "lit" : ""} />)}</span>
        </button>

        <div className="tdk-temp">
          <button type="button" onClick={() => set("driverTemp", Math.max(59, car.driverTemp - 1))} aria-label="Driver cooler"><I.MinusIcon size={18} /></button>
          <button type="button" className="tdk-tempval" onClick={() => setOpenPanel(openPanel === "climate" ? null : "climate")}>
            {car.driverTemp}&deg;
          </button>
          <button type="button" onClick={() => set("driverTemp", Math.min(82, car.driverTemp + 1))} aria-label="Driver warmer"><I.PlusIcon size={18} /></button>
        </div>

        <button type="button" className={"tdk" + (openPanel === "climate" ? " on" : "")}
          onClick={() => setOpenPanel(openPanel === "climate" ? null : "climate")} aria-label="Climate">
          <I.FanIcon size={25} />
        </button>

        <div className="tdk-temp">
          <button type="button" onClick={() => set("passengerTemp", Math.max(59, car.passengerTemp - 1))} aria-label="Passenger cooler"><I.MinusIcon size={18} /></button>
          <button type="button" className="tdk-tempval" onClick={() => setOpenPanel(openPanel === "climate" ? null : "climate")}>
            {car.passengerTemp}&deg;
          </button>
          <button type="button" onClick={() => set("passengerTemp", Math.min(82, car.passengerTemp + 1))} aria-label="Passenger warmer"><I.PlusIcon size={18} /></button>
        </div>

        <button type="button" className={"tdk tdk-seat" + (car.seatPassenger ? " on" : "")}
          onClick={() => set("seatPassenger", (car.seatPassenger + 1) % 4)} aria-label="Passenger seat heater">
          <I.SeatIcon size={23} />
          <span className="tdk-level">{[0, 1, 2].map((i) => <i key={i} className={car.seatPassenger > i ? "lit" : ""} />)}</span>
        </button>

        <div className="tdk-spacer" />

        <div className="tdk-apps">
          {APPS.map((a) => (
            <button
              key={a.id}
              type="button"
              className={"tdk" + (card === a.id ? " on" : "")}
              onClick={() => setCard(a.id)}
              aria-label={a.label}
            >
              <a.icon size={23} />
            </button>
          ))}
        </div>

        <div className="tdk-spacer" />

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

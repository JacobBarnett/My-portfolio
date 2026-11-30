import { useEffect, useRef, useState } from "react";
import * as I from "./Icons";

/* ───────────────────────── small primitives ────────────────────────── */

export function Toggle({ on, onChange, disabled }) {
  return (
    <button
      type="button"
      className={"tsw" + (on ? " on" : "")}
      onClick={() => !disabled && onChange(!on)}
      aria-pressed={on}
      disabled={disabled}
    >
      <span className="tsw-knob" />
    </button>
  );
}

export function Segmented({ value, options, onChange, wide }) {
  return (
    <div className={"tseg" + (wide ? " wide" : "")} role="group">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={"tseg-btn" + (value === o.value ? " on" : "")}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Row({ icon: Ic, label, hint, children }) {
  return (
    <div className="trow">
      {Ic ? <Ic size={22} className="trow-ic" /> : null}
      <div className="trow-text">
        <span className="trow-label">{label}</span>
        {hint ? <span className="trow-hint">{hint}</span> : null}
      </div>
      <div className="trow-ctl">{children}</div>
    </div>
  );
}

/** The big square buttons on the Quick Controls page. */
export function Tile({ icon: Ic, label, sub, on, onClick }) {
  return (
    <button type="button" className={"ttile" + (on ? " on" : "")} onClick={onClick}>
      <Ic size={30} />
      <span className="ttile-label">{label}</span>
      {sub ? <span className="ttile-sub">{sub}</span> : null}
    </button>
  );
}

export function Slider({ value, min = 0, max = 100, onChange, label }) {
  return (
    <label className="tslider">
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="tslider-val">{value}%</span>
    </label>
  );
}

/* ───────────────────────────── controls ────────────────────────────── */

const TABS = [
  { id: "quick", label: "Quick Controls", icon: I.CarIcon },
  { id: "lights", label: "Lights", icon: I.HeadlightIcon },
  { id: "locks", label: "Locks", icon: I.LockIcon },
  { id: "display", label: "Display", icon: I.DisplayIcon },
  { id: "driving", label: "Driving", icon: I.DrivingIcon },
  { id: "autopilot", label: "Autopilot", icon: I.AutopilotIcon },
  { id: "navigation", label: "Navigation", icon: I.NavIcon },
  { id: "safety", label: "Safety", icon: I.SafetyIcon },
  { id: "service", label: "Service", icon: I.ServiceIcon },
  { id: "software", label: "Software", icon: I.SoftwareIcon },
];

export function ControlsPanel({ car, set, toggle, onClose, odometer }) {
  const [tab, setTab] = useState("quick");

  return (
    <div className="tpanel tpanel-controls">
      <div className="tpanel-rail">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={"trail-btn" + (tab === t.id ? " on" : "")}
            onClick={() => setTab(t.id)}
          >
            <t.icon size={20} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      <div className="tpanel-body">
        <button type="button" className="tpanel-close" onClick={onClose} aria-label="Close controls">
          <I.CloseIcon size={22} />
        </button>

        {tab === "quick" && (
          <div className="tquick">
            <Tile icon={car.locked ? I.LockIcon : I.UnlockIcon} label={car.locked ? "Locked" : "Unlocked"} on={!car.locked} onClick={() => toggle("locked")} />
            <Tile icon={I.FrunkIcon} label="Frunk" sub={car.frunk ? "Open" : "Closed"} on={car.frunk} onClick={() => toggle("frunk")} />
            <Tile icon={I.TrunkIcon} label="Trunk" sub={car.trunk ? "Open" : "Closed"} on={car.trunk} onClick={() => toggle("trunk")} />
            <Tile icon={I.ChargePortIcon} label="Charge Port" sub={car.chargePort ? "Open" : "Closed"} on={car.chargePort} onClick={() => toggle("chargePort")} />
            <Tile icon={I.MirrorIcon} label="Fold Mirrors" on={car.mirrorsFolded} onClick={() => toggle("mirrorsFolded")} />
            <Tile icon={I.WiperIcon} label="Wipers" sub={car.wipers === 0 ? "Off" : `Speed ${car.wipers}`} on={car.wipers > 0} onClick={() => set("wipers", (car.wipers + 1) % 5)} />
            <Tile icon={I.SteeringIcon} label="Wheel Heat" on={car.wheelHeat} onClick={() => toggle("wheelHeat")} />
            <Tile icon={I.SentryIcon} label="Sentry Mode" on={car.sentry} onClick={() => toggle("sentry")} />
            <Tile icon={I.DogIcon} label="Dog Mode" sub={car.dogMode ? "Cabin 70°F" : undefined} on={car.dogMode} onClick={() => toggle("dogMode")} />
            <Tile icon={I.TentIcon} label="Camp Mode" on={car.campMode} onClick={() => toggle("campMode")} />
            <Tile icon={I.CabinLightIcon} label="Cabin Lights" on={car.cabinLights} onClick={() => toggle("cabinLights")} />
            <Tile icon={I.HazardIcon} label="Hazards" on={car.hazards} onClick={() => toggle("hazards")} />
          </div>
        )}

        {tab === "lights" && (
          <div className="tlist">
            <Row icon={I.HeadlightIcon} label="Headlights">
              <Segmented value={car.headlights} onChange={(v) => set("headlights", v)}
                options={[{ value: "off", label: "Off" }, { value: "park", label: "Park" }, { value: "on", label: "On" }, { value: "auto", label: "Auto" }]} />
            </Row>
            <Row icon={I.HighBeamIcon} label="High Beams" hint="Automatically dips for oncoming traffic">
              <Toggle on={car.highBeam} onChange={() => toggle("highBeam")} />
            </Row>
            <Row icon={I.FogIcon} label="Fog Lights"><Toggle on={car.fog} onChange={() => toggle("fog")} /></Row>
            <Row icon={I.CabinLightIcon} label="Cabin Overhead Lights">
              <Segmented value={car.cabinLightMode} onChange={(v) => set("cabinLightMode", v)}
                options={[{ value: "off", label: "Off" }, { value: "auto", label: "Auto" }, { value: "on", label: "On" }]} />
            </Row>
            <Row icon={I.SunIcon} label="Ambient Lighting"><Toggle on={car.ambient} onChange={() => toggle("ambient")} /></Row>
            <Row icon={I.CarIcon} label="Puddle Lights" hint="Lights the ground when a door opens">
              <Toggle on={car.puddle} onChange={() => toggle("puddle")} />
            </Row>
            <Row icon={I.HazardIcon} label="Hazard Lights"><Toggle on={car.hazards} onChange={() => toggle("hazards")} /></Row>
          </div>
        )}

        {tab === "locks" && (
          <div className="tlist">
            <Row icon={car.locked ? I.LockIcon : I.UnlockIcon} label="Lock Vehicle">
              <Toggle on={car.locked} onChange={() => toggle("locked")} />
            </Row>
            <Row icon={I.CarIcon} label="Walk-Away Door Lock" hint="Locks when your phone key moves away">
              <Toggle on={car.walkAwayLock} onChange={() => toggle("walkAwayLock")} />
            </Row>
            <Row icon={I.CarIcon} label="Unlock on Park"><Toggle on={car.unlockOnPark} onChange={() => toggle("unlockOnPark")} /></Row>
            <Row icon={I.DoorIcon} label="Child Safety Locks" hint="Rear doors cannot be opened from inside">
              <Toggle on={car.childLocks} onChange={() => toggle("childLocks")} />
            </Row>
            <Row icon={I.SafetyIcon} label="PIN to Drive"><Toggle on={car.pinToDrive} onChange={() => toggle("pinToDrive")} /></Row>
            <Row icon={I.LockIcon} label="Glovebox"><button type="button" className="tbtn" onClick={() => toggle("glovebox")}>{car.glovebox ? "Close" : "Open"}</button></Row>
          </div>
        )}

        {tab === "display" && (
          <div className="tlist">
            <Row icon={I.SunIcon} label="Brightness">
              <Slider value={car.brightness} min={10} max={100} label="Brightness" onChange={(v) => set("brightness", v)} />
            </Row>
            <Row icon={I.MoonIcon} label="Display Mode">
              <Segmented value={car.displayMode} onChange={(v) => set("displayMode", v)}
                options={[{ value: "day", label: "Day" }, { value: "night", label: "Night" }, { value: "auto", label: "Auto" }]} />
            </Row>
            <Row icon={I.DisplayIcon} label="Touchscreen Sounds"><Toggle on={car.touchSounds} onChange={() => toggle("touchSounds")} /></Row>
            <Row icon={I.DisplayIcon} label="Clean Screen" hint="Blanks the display for 15 seconds so you can wipe it">
              <button type="button" className="tbtn" onClick={() => set("cleanScreen", true)}>Clean</button>
            </Row>
            <Row icon={I.NavIcon} label="Distance Units">
              <Segmented value={car.units} onChange={(v) => set("units", v)}
                options={[{ value: "mi", label: "Miles" }, { value: "km", label: "Kilometres" }]} />
            </Row>
            <Row icon={I.EnergyIcon} label="Energy Display">
              <Segmented value={car.energyUnits} onChange={(v) => set("energyUnits", v)}
                options={[{ value: "pct", label: "Percent" }, { value: "range", label: "Distance" }]} />
            </Row>
          </div>
        )}

        {tab === "driving" && (
          <div className="tlist">
            <Row icon={I.DrivingIcon} label="Acceleration">
              <Segmented value={car.accel} onChange={(v) => set("accel", v)}
                options={[{ value: "chill", label: "Chill" }, { value: "standard", label: "Standard" }]} />
            </Row>
            <Row icon={I.SteeringIcon} label="Steering Mode">
              <Segmented value={car.steering} onChange={(v) => set("steering", v)}
                options={[{ value: "comfort", label: "Comfort" }, { value: "standard", label: "Standard" }, { value: "sport", label: "Sport" }]} />
            </Row>
            <Row icon={I.BoltIcon} label="Stopping Mode" hint="What the car does when you lift off the accelerator">
              <Segmented value={car.stopMode} onChange={(v) => set("stopMode", v)}
                options={[{ value: "creep", label: "Creep" }, { value: "roll", label: "Roll" }, { value: "hold", label: "Hold" }]} />
            </Row>
            <Row icon={I.CarIcon} label="Slip Start" hint="Allows the wheels to spin to free a stuck car">
              <Toggle on={car.slipStart} onChange={() => toggle("slipStart")} />
            </Row>
            <Row icon={I.ServiceIcon} label="Tow Mode"><Toggle on={car.towMode} onChange={() => toggle("towMode")} /></Row>
            <div className="tcards">
              <div className="tcard"><span className="tcard-k">Trip A</span><span className="tcard-v">148.2 mi</span></div>
              <div className="tcard"><span className="tcard-k">Trip B</span><span className="tcard-v">21.9 mi</span></div>
              <div className="tcard"><span className="tcard-k">Since last charge</span><span className="tcard-v">64.3 mi</span></div>
              <div className="tcard"><span className="tcard-k">Odometer</span><span className="tcard-v">{odometer.toLocaleString()} mi</span></div>
            </div>
          </div>
        )}

        {tab === "autopilot" && (
          <div className="tlist">
            <Row icon={I.AutopilotIcon} label="Autosteer" hint="Beta. Keep your hands on the wheel.">
              <Toggle on={car.autosteer} onChange={() => toggle("autosteer")} />
            </Row>
            <Row icon={I.NavIcon} label="Navigate on Autopilot"><Toggle on={car.nav0nAp} onChange={() => toggle("nav0nAp")} /></Row>
            <Row icon={I.CarIcon} label="Auto Lane Change"><Toggle on={car.autoLane} onChange={() => toggle("autoLane")} /></Row>
            <Row icon={I.CarIcon} label="Summon"><Toggle on={car.summon} onChange={() => toggle("summon")} /></Row>
            <Row icon={I.SafetyIcon} label="Lane Departure Avoidance">
              <Segmented value={car.laneDeparture} onChange={(v) => set("laneDeparture", v)}
                options={[{ value: "off", label: "Off" }, { value: "warn", label: "Warning" }, { value: "assist", label: "Assist" }]} />
            </Row>
            <Row icon={I.SafetyIcon} label="Forward Collision Warning">
              <Segmented value={car.fcw} onChange={(v) => set("fcw", v)}
                options={[{ value: "off", label: "Off" }, { value: "late", label: "Late" }, { value: "medium", label: "Medium" }, { value: "early", label: "Early" }]} />
            </Row>
            <Row icon={I.DrivingIcon} label="Set Speed Offset" hint={`${car.speedOffset > 0 ? "+" : ""}${car.speedOffset} mph over the limit`}>
              <div className="tstep">
                <button type="button" onClick={() => set("speedOffset", Math.max(-10, car.speedOffset - 1))} aria-label="Less"><I.MinusIcon size={18} /></button>
                <span>{car.speedOffset > 0 ? "+" : ""}{car.speedOffset}</span>
                <button type="button" onClick={() => set("speedOffset", Math.min(15, car.speedOffset + 1))} aria-label="More"><I.PlusIcon size={18} /></button>
              </div>
            </Row>
          </div>
        )}

        {tab === "navigation" && (
          <div className="tlist">
            <Row icon={I.NavIcon} label="Online Routing" hint="Uses live traffic to pick the route">
              <Toggle on={car.onlineRouting} onChange={() => toggle("onlineRouting")} />
            </Row>
            <Row icon={I.NavIcon} label="Avoid Tolls"><Toggle on={car.avoidTolls} onChange={() => toggle("avoidTolls")} /></Row>
            <Row icon={I.NavIcon} label="Avoid Ferries"><Toggle on={car.avoidFerries} onChange={() => toggle("avoidFerries")} /></Row>
            <Row icon={I.BoltIcon} label="Trip Planner" hint="Adds Supercharger stops to long routes">
              <Toggle on={car.tripPlanner} onChange={() => toggle("tripPlanner")} />
            </Row>
            <Row icon={I.MediaIcon} label="Navigation Volume">
              <Slider value={car.navVolume} label="Navigation volume" onChange={(v) => set("navVolume", v)} />
            </Row>
          </div>
        )}

        {tab === "safety" && (
          <div className="tlist">
            <Row icon={I.SentryIcon} label="Sentry Mode" hint="Watches the car while it is parked">
              <Toggle on={car.sentry} onChange={() => toggle("sentry")} />
            </Row>
            <Row icon={I.CameraIcon} label="Dashcam"><Toggle on={car.dashcam} onChange={() => toggle("dashcam")} /></Row>
            <Row icon={I.SafetyIcon} label="PIN to Drive"><Toggle on={car.pinToDrive} onChange={() => toggle("pinToDrive")} /></Row>
            <Row icon={I.DrivingIcon} label="Speed Limit Warning">
              <Segmented value={car.speedWarn} onChange={(v) => set("speedWarn", v)}
                options={[{ value: "off", label: "Off" }, { value: "chime", label: "Chime" }, { value: "display", label: "Display" }]} />
            </Row>
            <Row icon={I.MediaIcon} label="Joe Mode" hint="Softens chimes so a sleeping passenger stays asleep">
              <Toggle on={car.joeMode} onChange={() => toggle("joeMode")} />
            </Row>
          </div>
        )}

        {tab === "service" && (
          <div className="tlist">
            <div className="ttire">
              {[["FL", 42], ["FR", 42], ["RL", 41], ["RR", 42]].map(([pos, psi]) => (
                <div key={pos} className="ttire-cell">
                  <span className="ttire-pos">{pos}</span>
                  <span className="ttire-psi">{psi}</span>
                  <span className="ttire-unit">PSI</span>
                </div>
              ))}
            </div>
            <Row icon={I.ServiceIcon} label="Car Wash Mode" hint="Closes the windows, locks the ports and disables the wipers">
              <Toggle on={car.carWash} onChange={() => toggle("carWash")} />
            </Row>
            <Row icon={I.ServiceIcon} label="Tow Mode"><Toggle on={car.towMode} onChange={() => toggle("towMode")} /></Row>
            <div className="tcards">
              <div className="tcard"><span className="tcard-k">Odometer</span><span className="tcard-v">{odometer.toLocaleString()} mi</span></div>
              <div className="tcard"><span className="tcard-k">VIN</span><span className="tcard-v">5YJ3E1EA7PF000000</span></div>
              <div className="tcard"><span className="tcard-k">Wheels</span><span className="tcard-v">19" Sport</span></div>
              <div className="tcard"><span className="tcard-k">Drive unit</span><span className="tcard-v">Dual motor</span></div>
            </div>
          </div>
        )}

        {tab === "software" && (
          <div className="tsoftware">
            <div className="tsw-head">
              <span className="tsw-ver">2026.8.3</span>
              <span className="tsw-car">Jacob&rsquo;s Tesla</span>
            </div>
            <p className="tsw-note">
              This screen is a reconstruction, written in React with no Tesla code in it.
              The map is live OpenStreetMap data, the music is a real Spotify connection,
              and every control below moves state that the rest of the screen reads.
            </p>
            <div className="tcards">
              <div className="tcard"><span className="tcard-k">Software</span><span className="tcard-v">2026.8.3</span></div>
              <div className="tcard"><span className="tcard-k">Autopilot computer</span><span className="tcard-v">Hardware 4.0</span></div>
              <div className="tcard"><span className="tcard-k">Map data</span><span className="tcard-v">OpenStreetMap</span></div>
              <div className="tcard"><span className="tcard-k">Built with</span><span className="tcard-v">React, Leaflet, three.js</span></div>
            </div>
            <button type="button" className="tbtn tbtn-wide" onClick={() => set("updating", !car.updating)}>
              {car.updating ? "Installing…" : "Check for updates"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── climate ─────────────────────────────── */

export function ClimatePanel({ car, set, toggle, onClose }) {
  const seatLabel = ["Off", "Low", "Medium", "High"];
  return (
    <div className="tpanel tpanel-climate">
      <div className="tclimate-head">
        <span>Climate</span>
        <button type="button" className="tpanel-close static" onClick={onClose} aria-label="Close climate">
          <I.CloseIcon size={20} />
        </button>
      </div>

      <div className="tclimate-temps">
        {[["driverTemp", "Driver"], ["passengerTemp", "Passenger"]].map(([key, label]) => (
          <div key={key} className="tclimate-dial">
            <span className="tcd-label">{label}</span>
            <div className="tcd-row">
              <button type="button" onClick={() => set(key, Math.max(59, car[key] - 1))} aria-label={`${label} cooler`}>
                <I.MinusIcon size={20} />
              </button>
              <span className="tcd-val">{car[key]}&deg;</span>
              <button type="button" onClick={() => set(key, Math.min(82, car[key] + 1))} aria-label={`${label} warmer`}>
                <I.PlusIcon size={20} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="tclimate-grid">
        <Tile icon={I.FanIcon} label="Auto" on={car.autoClimate} onClick={() => toggle("autoClimate")} />
        <Tile icon={I.AcIcon} label="A/C" on={car.ac} onClick={() => toggle("ac")} />
        <Tile icon={I.HeatIcon} label="Heat" on={car.heat} onClick={() => toggle("heat")} />
        <Tile icon={I.RecircIcon} label="Recirculate" on={car.recirc} onClick={() => toggle("recirc")} />
        <Tile icon={I.DefrostFrontIcon} label="Front Defrost" on={car.defrostFront} onClick={() => toggle("defrostFront")} />
        <Tile icon={I.DefrostRearIcon} label="Rear Defrost" on={car.defrostRear} onClick={() => toggle("defrostRear")} />
      </div>

      <div className="tclimate-fan">
        <I.FanIcon size={22} />
        <input
          type="range" min="0" max="10" value={car.fan}
          aria-label="Fan speed"
          onChange={(e) => set("fan", Number(e.target.value))}
        />
        <span>{car.fan === 0 ? "Off" : car.fan}</span>
      </div>

      <div className="tclimate-seats">
        {[["seatDriver", "Driver seat"], ["seatPassenger", "Passenger seat"]].map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={"tseat" + (car[key] > 0 ? " on" : "")}
            onClick={() => set(key, (car[key] + 1) % 4)}
          >
            <I.SeatIcon size={26} />
            <span className="tseat-label">{label}</span>
            <span className="tseat-level">
              {[0, 1, 2].map((i) => (
                <i key={i} className={car[key] > i ? "lit" : ""} />
              ))}
            </span>
            <span className="tseat-word">{seatLabel[car[key]]}</span>
          </button>
        ))}
        <button
          type="button"
          className={"tseat" + (car.wheelHeat ? " on" : "")}
          onClick={() => toggle("wheelHeat")}
        >
          <I.SteeringIcon size={26} />
          <span className="tseat-label">Steering wheel</span>
          <span className="tseat-word">{car.wheelHeat ? "On" : "Off"}</span>
        </button>
      </div>
    </div>
  );
}

/* ─────────────────────────────── apps ──────────────────────────────── */

/** A consumption trace, drawn from the trip rather than from a picture of one. */
export function EnergyApp({ car }) {
  const avg = 248;
  const pts = useRef(
    Array.from({ length: 30 }, (_, i) => {
      const t = i / 29;
      return 190 + Math.sin(t * 7.4) * 55 + Math.sin(t * 2.1) * 40 + (t > 0.6 ? 45 : 0);
    }),
  ).current;
  const w = 560;
  const h = 170;
  const max = 340;
  const path = pts
    .map((v, i) => `${i ? "L" : "M"}${(i / (pts.length - 1)) * w} ${h - (v / max) * h}`)
    .join(" ");
  return (
    <div className="tapp tapp-energy">
      <div className="tapp-head"><I.EnergyIcon size={22} /><span>Energy</span></div>
      <div className="tenergy-stats">
        <div><span className="tcard-k">Average</span><span className="tcard-v">{avg} Wh/mi</span></div>
        <div><span className="tcard-k">Projected range</span><span className="tcard-v">{car.range} mi</span></div>
        <div><span className="tcard-k">Last 30 miles</span><span className="tcard-v">231 Wh/mi</span></div>
      </div>
      <svg className="tenergy-chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Energy consumption over the last 30 miles">
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1="0" x2={w} y1={h * g} y2={h * g} stroke="rgba(255,255,255,.08)" strokeWidth="1" />
        ))}
        <line x1="0" x2={w} y1={h - (avg / max) * h} y2={h - (avg / max) * h} stroke="rgba(255,255,255,.3)" strokeDasharray="4 5" strokeWidth="1" />
        <path d={`${path} L${w} ${h} L0 ${h} Z`} fill="rgba(62,106,225,.22)" />
        <path d={path} fill="none" stroke="#5b8cff" strokeWidth="2.2" strokeLinejoin="round" />
      </svg>
      <div className="tenergy-axis"><span>30 mi ago</span><span>Now</span></div>
    </div>
  );
}

export function PhoneApp() {
  const calls = [
    { name: "Forrest Chang", when: "Today, 9:41 AM", kind: "Outgoing" },
    { name: "Mum", when: "Yesterday, 7:12 PM", kind: "Incoming" },
    { name: "Tesla Service", when: "Monday, 2:30 PM", kind: "Missed" },
    { name: "Jay Ungos", when: "Monday, 11:05 AM", kind: "Incoming" },
  ];
  return (
    <div className="tapp">
      <div className="tapp-head"><I.PhoneIcon size={22} /><span>Phone</span></div>
      <ul className="tcalls">
        {calls.map((c) => (
          <li key={c.name}>
            <span className="tcall-av">{c.name.split(" ").map((p) => p[0]).join("")}</span>
            <span className="tcall-text">
              <span className="tcall-name">{c.name}</span>
              <span className={"tcall-when" + (c.kind === "Missed" ? " missed" : "")}>{c.kind} &middot; {c.when}</span>
            </span>
            <I.PhoneIcon size={20} className="tcall-go" />
          </li>
        ))}
      </ul>
      <p className="tapp-note">Bluetooth is paired but no phone is in range.</p>
    </div>
  );
}

export function CalendarApp() {
  const items = [
    { t: "09:30", name: "Standup", where: "Google Meet" },
    { t: "11:00", name: "DiDX staging review", where: "With Jay" },
    { t: "14:00", name: "Drive to Irvine", where: "32 min, leave 13:28" },
    { t: "16:30", name: "Supercharger — Brea Mall", where: "18 min to 80%" },
  ];
  return (
    <div className="tapp">
      <div className="tapp-head"><I.CalendarIcon size={22} /><span>Calendar</span></div>
      <ul className="tagenda">
        {items.map((i) => (
          <li key={i.t}>
            <span className="tag-time">{i.t}</span>
            <span className="tag-body"><span className="tag-name">{i.name}</span><span className="tag-where">{i.where}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The rear camera, drawn with the guide lines that bend with the wheel. */
export function CameraApp({ car }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return undefined;
    const ctx = c.getContext("2d");
    if (!ctx) return undefined;
    let raf = 0;
    let t = 0;
    const draw = () => {
      const w = (c.width = c.clientWidth);
      const h = (c.height = c.clientHeight);
      ctx.clearRect(0, 0, w, h);
      // tarmac
      const g = ctx.createLinearGradient(0, h * 0.25, 0, h);
      g.addColorStop(0, "#23262b");
      g.addColorStop(1, "#0e1013");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#171a1f";
      ctx.fillRect(0, 0, w, h * 0.26);
      // lane markings receding
      ctx.strokeStyle = "rgba(240,240,240,.5)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const k = ((i + (t % 1)) / 6) ** 2;
        const y = h * 0.28 + k * h * 0.72;
        const half = (k * 0.42 + 0.04) * w;
        ctx.globalAlpha = 0.18 + k * 0.5;
        ctx.beginPath();
        ctx.moveTo(w / 2 - half, y);
        ctx.lineTo(w / 2 - half + 26, y);
        ctx.moveTo(w / 2 + half - 26, y);
        ctx.lineTo(w / 2 + half, y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // the parking guides, curving with the steering angle
      const bend = car.steering === "sport" ? 0.26 : car.steering === "comfort" ? 0.1 : 0.18;
      const bands = [
        [0.3, "rgba(80,220,120,.9)"],
        [0.58, "rgba(240,200,70,.9)"],
        [0.86, "rgba(235,80,70,.9)"],
      ];
      bands.forEach(([k, col], i) => {
        const y = h * (0.34 + k * 0.58);
        const half = (k * 0.4 + 0.08) * w;
        const off = bend * (k ** 2) * w * 0.25;
        ctx.strokeStyle = col;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(w / 2 - half + off, y);
        ctx.lineTo(w / 2 + half + off, y);
        ctx.stroke();
        if (i === 2) {
          ctx.beginPath();
          ctx.moveTo(w / 2 - half + off, y);
          ctx.lineTo(w / 2 - half * 0.42, h * 0.34);
          ctx.moveTo(w / 2 + half + off, y);
          ctx.lineTo(w / 2 + half * 0.42, h * 0.34);
          ctx.strokeStyle = "rgba(255,255,255,.35)";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      });
      t += 0.012;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [car.steering]);
  return (
    <div className="tapp tapp-camera">
      <div className="tapp-head"><I.CameraIcon size={22} /><span>Rear camera</span></div>
      <canvas ref={ref} className="tcam" />
      <p className="tapp-note">Guides bend with the steering mode set under Controls &rarr; Driving.</p>
    </div>
  );
}

/* ─────────────────────────────── toybox ─────────────────────────────── */

function Sketchpad() {
  const ref = useRef(null);
  const drawing = useRef(false);
  const [colour, setColour] = useState("#5b8cff");
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = c.clientWidth;
    c.height = c.clientHeight;
  }, []);
  const pos = (e) => {
    const r = ref.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const start = (e) => {
    drawing.current = true;
    const ctx = ref.current.getContext("2d");
    const [x, y] = pos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ref.current.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (!drawing.current) return;
    const ctx = ref.current.getContext("2d");
    const [x, y] = pos(e);
    ctx.strokeStyle = colour;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const end = () => { drawing.current = false; };
  return (
    <div className="tsketch">
      <div className="tsketch-bar">
        {["#5b8cff", "#ff6b6b", "#ffd166", "#5ddc92", "#ffffff"].map((c) => (
          <button key={c} type="button" className={"tsketch-sw" + (colour === c ? " on" : "")}
            style={{ background: c }} onClick={() => setColour(c)} aria-label={`Colour ${c}`} />
        ))}
        <button type="button" className="tbtn" onClick={() => {
          const ctx = ref.current.getContext("2d");
          ctx.clearRect(0, 0, ref.current.width, ref.current.height);
        }}>Clear</button>
      </div>
      <canvas ref={ref} className="tsketch-pad" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
    </div>
  );
}

function Fireplace() {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return undefined;
    const ctx = c.getContext("2d");
    if (!ctx) return undefined;
    let raf = 0;
    const parts = Array.from({ length: 180 }, () => ({
      x: Math.random(), y: Math.random(), v: 0.004 + Math.random() * 0.01,
      r: 2 + Math.random() * 16, h: Math.random(),
    }));
    const draw = () => {
      const w = (c.width = c.clientWidth);
      const h = (c.height = c.clientHeight);
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (const p of parts) {
        p.y -= p.v;
        if (p.y < 0) { p.y = 1; p.x = 0.2 + Math.random() * 0.6; }
        const px = (p.x + Math.sin((p.y + p.h) * 9) * 0.03) * w;
        const py = p.y * h;
        const life = p.y;
        const g = ctx.createRadialGradient(px, py, 0, px, py, p.r * (0.6 + life));
        g.addColorStop(0, `rgba(255,${160 + life * 70 | 0},60,${(0.5 * life).toFixed(2)})`);
        g.addColorStop(1, "rgba(180,40,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, p.r * (0.6 + life), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="tfire" />;
}

export function ToyboxApp({ car, set }) {
  const [open, setOpen] = useState(null);
  const items = [
    { id: "rainbow", label: "Rainbow Road", sub: car.rainbow ? "On" : "Off" },
    { id: "sketch", label: "Sketchpad" },
    { id: "fire", label: "Fireplace" },
    { id: "emissions", label: "Emissions Testing" },
  ];
  const fart = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ac = new Ctx();
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(130, ac.currentTime);
      o.frequency.exponentialRampToValueAtTime(58, ac.currentTime + 0.42);
      g.gain.setValueAtTime(0.18, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.5);
      o.connect(g).connect(ac.destination);
      o.start();
      o.stop(ac.currentTime + 0.5);
      o.onended = () => ac.close();
    } catch {
      /* no audio available, which is fine */
    }
  };
  return (
    <div className="tapp tapp-toybox">
      <div className="tapp-head"><I.ToyboxIcon size={22} /><span>Toybox</span></div>
      <div className="ttoy-grid">
        {items.map((i) => (
          <button
            key={i.id}
            type="button"
            className={"ttoy" + (open === i.id || (i.id === "rainbow" && car.rainbow) ? " on" : "")}
            onClick={() => {
              if (i.id === "rainbow") set("rainbow", !car.rainbow);
              else if (i.id === "emissions") { fart(); setOpen("emissions"); }
              else setOpen(open === i.id ? null : i.id);
            }}
          >
            <span className="ttoy-label">{i.label}</span>
            {i.sub ? <span className="ttoy-sub">{i.sub}</span> : null}
          </button>
        ))}
      </div>
      {open === "sketch" && <Sketchpad />}
      {open === "fire" && <Fireplace />}
      {open === "emissions" && <p className="tapp-note">Press it again. The seat selector is not implemented, and that is probably for the best.</p>}
    </div>
  );
}

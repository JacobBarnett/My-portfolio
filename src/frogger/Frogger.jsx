import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import {
  COLS, ROWS, TICK_HZ, TICK_MS, GOAL_ROW, START,
  carsAt,
} from "./sim.mjs";
import { dangerMap } from "./solver.mjs";
import { DIFFICULTIES, DEFAULT_DIFFICULTY, COUNTDOWN_TICKS, createRace, stepRace, progress } from "./race.mjs";
import { CELL, TILT, cellToWorld, laneZ, boardExtent, fitOrtho } from "./layout.mjs";
import {
  buildStreet, buildVehicle, buildFrog, vehicleKindFor, paintFor,
  installEnvironment, surfaceY, resetScenery, FROG_SKINS,
} from "./scenery";
import "./Frogger.css";

const GOLD = 0xc8a96e;
const MINT = 0x68d391;

/** Keys to moves. Arrows and WASD, because people reach for both. */
const KEYMAP = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  w: "up", s: "down", a: "left", d: "right",
  W: "up", S: "down", A: "left", D: "right",
};

/** How far ahead the danger overlay looks, in ticks. */
const DANGER_HORIZON = 42;

/** A press stays live for this long, so a slightly early one still counts. */
const BUFFER_TICKS = 10;

const randomSeed = () => 1 + Math.floor(Math.random() * 100000);
const secs = (ticks) => (ticks / TICK_HZ).toFixed(2);

export default function Frogger() {
  const mountRef = useRef(null);
  const [difficulty, setDifficulty] = useState(DEFAULT_DIFFICULTY);
  const [seed, setSeed] = useState(randomSeed);
  const [showRoute, setShowRoute] = useState(true);
  const [showDanger, setShowDanger] = useState(false);
  const [hud, setHud] = useState(() => emptyHud());
  const [webglFailed, setWebglFailed] = useState(false);
  // The road is explained before it starts, not during the countdown. Held in
  // a ref as well as state because the frame loop reads it every frame and
  // must not be torn down and rebuilt to notice.
  const [intro, setIntro] = useState(true);
  const heldRef = useRef(true);

  // The race itself lives in a ref. Putting sixty state updates a second
  // through React would spend more time reconciling than simulating; the HUD
  // is sampled off it a few times a second instead.
  const raceRef = useRef(null);
  const inputRef = useRef(null);
  const sceneRef = useRef(null);
  const optionsRef = useRef({ showRoute, showDanger });
  optionsRef.current = { showRoute, showDanger };

  const reset = useCallback((nextSeed, nextDifficulty) => {
    raceRef.current = createRace(nextSeed, nextDifficulty);
    inputRef.current = null;
    if (sceneRef.current) sceneRef.current.rebuild(raceRef.current.world);
    setHud(emptyHud());
  }, []);

  useEffect(() => { reset(seed, difficulty); }, [seed, difficulty, reset]);

  const begin = useCallback(() => {
    setIntro(false);
    heldRef.current = false;
    reset(seed, difficulty);
  }, [seed, difficulty, reset]);

  // ── the scene ──
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (err) {
      setWebglFailed(true);
      return undefined;
    }
    // Capped at 1.5 rather than 2. The board is fill-bound -- a dusk scene
    // with clearcoat paint, glass and a dozen additive light pools -- and the
    // jump from 1.5 to 2 costs nearly half the frame for a difference nobody
    // reports seeing at this size.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    // Leaning back from straight down is what turns a flat grid into a place.
    // Straight down reads as a spreadsheet; too low and the far lanes hide
    // behind the near ones.
    const dist = 40;
    camera.position.set(0, Math.cos(TILT) * dist, Math.sin(TILT) * dist);
    camera.lookAt(0, 0, 0);

    // Dusk, with the sun low and to one side. A low sun is what gives a
    // vehicle a long shadow and a lit flank, and a long shadow across the
    // tarmac is most of what tells you the cars are objects on a surface
    // rather than sprites over a picture of one.
    // Higher and weaker than it was. At 2.1 from thirty degrees up, every
    // face turned towards the sun blew out to cream and the paint colour went
    // with it -- a navy car with a sand-coloured door. The shadows are shorter
    // for it, and the cars keep their colour.
    const sun = new THREE.DirectionalLight(0xfff0dc, 1.5);
    sun.position.set(-8, 14, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.bias = -0.0007;
    sun.shadow.normalBias = 0.022;
    const { width, depth } = boardExtent();
    const sc = sun.shadow.camera;
    sc.left = -width; sc.right = width; sc.top = depth; sc.bottom = -depth;
    sc.near = 1; sc.far = 60;
    scene.add(sun);
    // Kept low on purpose: the environment below carries most of the fill, and
    // stacking an ambient on top of it flattens the paint back out again.
    scene.add(new THREE.AmbientLight(0x33465f, 0.62));
    scene.add(new THREE.HemisphereLight(0x8fb0d2, 0x0d131b, 0.6));
    scene.environment = installEnvironment(renderer);

    const world3 = new THREE.Group();
    scene.add(world3);

    const laneGroup = new THREE.Group();
    const carGroup = new THREE.Group();
    const routeGroup = new THREE.Group();
    const dangerGroup = new THREE.Group();
    world3.add(laneGroup, carGroup, routeGroup, dangerGroup);

    const playerMesh = buildFrog(FROG_SKINS.player);
    const aiMesh = buildFrog(FROG_SKINS.ai);
    world3.add(playerMesh, aiMesh);

    const state = { cars: [], danger: [], routeLine: null };

    // Vehicles are clones, so their geometry belongs to a template that later
    // rebuilds still need. Detaching must not dispose.
    function detach(group) {
      while (group.children.length) group.remove(group.children[group.children.length - 1]);
    }

    // The street never changes: only the traffic on it does. Building it once
    // means a new seed costs nine vehicles, not a road.
    laneGroup.add(buildStreet());

    // The far bank keeps its gold lip, so the thing you are racing to is the
    // thing that looks like a finish line.
    const lip = new THREE.Mesh(
      new THREE.BoxGeometry(COLS * CELL, 0.055, 0.07),
      new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.4, metalness: 0.45 }),
    );
    lip.position.set(0, surfaceY(GOAL_ROW) + 0.028, laneZ(GOAL_ROW) - CELL / 2 + 0.035);
    laneGroup.add(lip);

    const dangerGeo = new THREE.PlaneGeometry(CELL * 0.98, CELL * 0.98);
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const cell = new THREE.Mesh(
          dangerGeo,
          new THREE.MeshBasicMaterial({ color: 0xff5c5c, transparent: true, opacity: 0, depthWrite: false }),
        );
        cell.rotation.x = -Math.PI / 2;
        const p = cellToWorld(row, col);
        cell.position.set(p.x, surfaceY(row) + 0.02, p.z);
        cell.renderOrder = 3;
        cell.visible = false;
        dangerGroup.add(cell);
        state.danger.push({ row, col, mesh: cell });
      }
    }

    function rebuild(world) {
      detach(carGroup);
      state.cars = [];

      world.lanes.forEach((lane, row) => {
        if (lane.kind !== "road") return;
        lane.cars.forEach((car, i) => {
          const kind = vehicleKindFor(world.seed, row, i, car.len);
          const mesh = buildVehicle(kind, paintFor(world.seed, row, i, kind));
          // The model faces +x. A lane running the other way turns round; it
          // does not reverse down the street.
          mesh.rotation.y = lane.dir > 0 ? 0 : Math.PI;
          // A second copy, shown only while the first is half off the board,
          // so a car leaving one edge slides in at the other instead of
          // vanishing and reappearing a frame later.
          const ghost = buildVehicle(kind, paintFor(world.seed, row, i, kind));
          ghost.rotation.y = mesh.rotation.y;
          ghost.visible = false;
          carGroup.add(mesh, ghost);
          state.cars.push({ row, index: i, len: car.len, mesh, ghost });
        });
      });
    }

    function drawRoute(cells) {
      if (state.routeLine) {
        routeGroup.remove(state.routeLine);
        state.routeLine.geometry.dispose();
        state.routeLine = null;
      }
      if (!cells || cells.length < 2) return;
      const pts = cells.map((c) => {
        const p = cellToWorld(c.row, c.col);
        return new THREE.Vector3(p.x, surfaceY(c.row) + 0.045, p.z);
      });
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({ color: MINT, transparent: true, opacity: 0.75 }),
      );
      routeGroup.add(line);
      state.routeLine = line;
    }

    sceneRef.current = { rebuild, drawRoute };
    if (raceRef.current) rebuild(raceRef.current.world);

    // ── sizing ──
    // Watch the element, not the window: a phone rotating fires resize before
    // the layout settles, and the panel can change size while the window does
    // not. A zero dimension is skipped because dividing by it hands the camera
    // a projection it never recovers from.
    const resize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (!w || !h) return;
      const { halfW, halfH } = fitOrtho(w / h);
      camera.left = -halfW; camera.right = halfW;
      camera.top = halfH; camera.bottom = -halfH;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    resize();

    // ── the loop ──
    // A fixed timestep, because the simulation has to agree with a solver that
    // reasoned about exact ticks. Rendering interpolates on top; the physics
    // never does.
    // Both frogs start on the same square and spend much of a race on the
    // same one, so each is nudged to its own side of whatever cell it is in.
    // A seventh of a cell is enough to tell them apart and far too little to
    // change which cell either of them is standing in.
    const LANE_OFFSET = 0.15;
    const smooth = {
      player: { ...cellToWorld(START.row, START.col), lift: 0 },
      ai: { ...cellToWorld(START.row, START.col), lift: 0 },
    };
    smooth.player.x -= LANE_OFFSET;
    smooth.ai.x += LANE_OFFSET;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let hudAt = 0;

    const ease = (cur, target, dt) => cur + (target - cur) * Math.min(1, dt * 17);

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      let race = raceRef.current;
      if (race && heldRef.current) {
        // Keep drawing — the street and the traffic are worth looking at
        // behind the card — but do not bank the time, or the countdown is
        // already spent by the time anyone presses Start.
        acc = 0;
      } else if (race) {
        acc += dt * 1000;
        let budget = 8; // never spiral if the tab was backgrounded
        while (acc >= TICK_MS && budget-- > 0) {
          acc -= TICK_MS;
          const buffered = inputRef.current;
          const offer = buffered && race.tick < buffered.expires ? buffered.move : null;
          const before = race.player.inputs.length;
          race = stepRace(race, offer);
          if (race.player.inputs.length !== before) inputRef.current = null;
          else if (buffered && race.tick >= buffered.expires) inputRef.current = null;
        }
        raceRef.current = race;
      }

      if (race) {
        const { showRoute: wantRoute, showDanger: wantDanger } = optionsRef.current;

        const span = COLS * CELL;
        const edge = span / 2;
        for (const c of state.cars) {
          const live = carsAt(race.world, c.row, race.tick)[c.index];
          if (!live) continue;
          // `live.x` is the car's leading cell edge in cell space, so its
          // centre is half a length further on, and a cell's centre is half a
          // cell past its index.
          const raw = (live.x + c.len / 2 - 0.5 - (COLS - 1) / 2) * CELL;
          const x = ((((raw + edge) % span) + span) % span) - edge;
          const z = laneZ(c.row);
          c.mesh.position.set(x, 0, z);

          const half = (c.len * CELL) / 2;
          if (x + half > edge) {
            c.ghost.position.set(x - span, 0, z);
            c.ghost.visible = true;
          } else if (x - half < -edge) {
            c.ghost.position.set(x + span, 0, z);
            c.ghost.visible = true;
          } else {
            c.ghost.visible = false;
          }
        }

        const place = (mesh, key, frogState) => {
          const target = cellToWorld(frogState.row, frogState.col);
          target.x += key === "player" ? -LANE_OFFSET : LANE_OFFSET;
          const ground = surfaceY(frogState.row);
          const s = smooth[key];
          const dx = target.x - s.x;
          const dz = target.z - s.z;
          s.x = ease(s.x, target.x, dt);
          s.z = ease(s.z, target.z, dt);
          s.ground = ease(s.ground ?? ground, ground, dt);
          // A hop, not a slide: how far there still is to go is how far
          // through the leap the frog is, which drives both the arc and the
          // legs. A frog that slides with its legs folded is a bean on ice.
          const togo = Math.hypot(dx, dz);
          const k = Math.min(1, togo / 0.72);
          s.lift = k * 0.3;
          mesh.position.set(s.x, s.ground + s.lift, s.z);
          mesh.visible = frogState.alive;
          mesh.userData.setHop?.(k);
          // The model faces -z, which is the way to the far bank. Rotating by
          // -90 degrees turns that to +x; +90 turns it to -x.
          const facing = Math.abs(dx) > Math.abs(dz)
            ? (dx > 0 ? -Math.PI / 2 : Math.PI / 2)
            : dz > 0 ? Math.PI : 0;
          if (togo > 0.02) mesh.rotation.y = facing;
        };
        place(playerMesh, "player", race.player);
        place(aiMesh, "ai", race.ai);

        drawRouteIfChanged(race, wantRoute);

        if (wantDanger && race.tick % 3 === 0) {
          // A linear fade tinted nearly every square and read as one red wash.
          // Squaring it keeps the cells about to be hit bright and lets the
          // rest fall away, which is the gradient that carries the meaning.
          const map = dangerMap(race.world, race.tick, DANGER_HORIZON);
          for (const d of state.danger) {
            const v = map[d.row][d.col];
            let opacity = 0;
            let warm = 0;
            if (v === -1) {
              opacity = 0.5;
            } else if (Number.isFinite(v)) {
              const near = Math.max(0, 1 - v / DANGER_HORIZON);
              opacity = 0.44 * near * near;
              warm = 1 - near;
            }
            d.mesh.visible = opacity > 0.015;
            d.mesh.material.opacity = opacity;
            // Imminent is red, further off shades to amber, so the eye reads
            // time-to-impact and not just "occupied or not".
            d.mesh.material.color.setRGB(1, 0.36 + warm * 0.46, 0.36 - warm * 0.18);
          }
        } else if (!wantDanger && state.dangerShown) {
          for (const d of state.danger) d.mesh.visible = false;
        }
        state.dangerShown = wantDanger;

        if (now - hudAt > 90) {
          hudAt = now;
          setHud(readHud(race));
        }
      }

      renderer.render(scene, camera);
    };

    let lastRouteKey = "";
    function drawRouteIfChanged(race, want) {
      const key = want ? `${race.aiReplans}:${race.aiRoute.length}` : "off";
      if (key === lastRouteKey) return;
      lastRouteKey = key;
      drawRoute(want ? race.aiRoute : null);
    }

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      sceneRef.current = null;
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material?.dispose?.();
      });
      // The scene walk above reaches shared geometry and materials that the
      // scenery module is still holding references to, so the caches have to
      // go with it or the next mount draws with dead buffers.
      resetScenery();
      scene.environment?.dispose?.();
      renderer.dispose();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
    };
  }, []);

  // ── input ──
  const press = useCallback((move) => {
    const race = raceRef.current;
    if (!race || race.winner) return;
    inputRef.current = { move, expires: race.tick + BUFFER_TICKS };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      const move = KEYMAP[e.key];
      if (!move) return;
      e.preventDefault(); // or the arrows scroll the page out from under you
      press(move);
    };
    window.addEventListener("keydown", onKey, { passive: false });
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  const touch = useRef(null);
  const onTouchStart = (e) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.hypot(dx, dy) < 24) return; // a tap is not a swipe
    if (Math.abs(dx) > Math.abs(dy)) press(dx > 0 ? "right" : "left");
    else press(dy > 0 ? "down" : "up");
  };

  const diff = DIFFICULTIES[difficulty];
  const result = useMemo(() => describeResult(hud), [hud]);

  return (
    <div className="fg-root">
      <header className="fg-topbar">
        <div className="fg-brand">
          <a className="fg-back" href="/">&larr;</a>
          <h1 className="fg-title">Crossing</h1>
          <span className="fg-sub">you vs a space&#8209;time search</span>
        </div>
        <div className="fg-clock">
          <span className="fg-clock-val">{hud.racing ? secs(hud.elapsed) : hud.countdownLabel}</span>
          <span className="fg-clock-label">{hud.racing ? "seconds" : "get ready"}</span>
        </div>
      </header>

      <div className="fg-main">
        <aside className="fg-panel fg-panel-left">
          <section className="fg-sect">
            <h2 className="fg-sect-title">Difficulty</h2>
            <div className="fg-diffs">
              {Object.values(DIFFICULTIES).map((d) => (
                <button
                  key={d.key}
                  className={`fg-diff${d.key === difficulty ? " is-on" : ""}`}
                  onClick={() => setDifficulty(d.key)}
                >
                  <span className="fg-diff-name">{d.label}</span>
                </button>
              ))}
            </div>
            <p className="fg-blurb">{diff.blurb}</p>
            <div className="fg-row fg-row-tight">
              <span className="fg-row-k">Opponent</span>
              <span className="fg-row-v">{diff.traffic}</span>
            </div>
            <div className="fg-row fg-row-tight">
              <span className="fg-row-k">Traffic</span>
              <span className="fg-row-v">The same on all three</span>
            </div>
          </section>

          <section className="fg-sect">
            <h2 className="fg-sect-title">Progress</h2>
            <Bar label="You" value={hud.progress.player} tone="gold" note={hud.finished.player ? `${secs(hud.finished.player - COUNTDOWN_TICKS)}s` : `${hud.deaths.player} lost`} />
            <Bar label="Search" value={hud.progress.ai} tone="mint" note={hud.finished.ai ? `${secs(hud.finished.ai - COUNTDOWN_TICKS)}s` : `${hud.deaths.ai} lost`} />
          </section>

          <section className="fg-sect">
            <h2 className="fg-sect-title">What it is doing</h2>
            <Row k="States searched" v={hud.expanded.toLocaleString("en-US")} />
            <Row k="Plans made" v={hud.replans} />
            <Row k="Lookahead" v={`${secs(diff.horizon)}s`} />
            <Row k="Seed" v={seed} />
          </section>
        </aside>

        <div
          className="fg-viewport"
          ref={mountRef}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          {webglFailed && (
            <div className="fg-nogl">
              This board needs WebGL, and this browser would not give it up.
            </div>
          )}
          {!hud.racing && !hud.winner && !intro && (
            <div className="fg-count"><span>{hud.countdownLabel}</span></div>
          )}
          {intro && (
            <div className="fg-over">
              <div className="fg-over-card fg-intro">
                <h2 className="fg-over-head">How this works</h2>
                <p>
                  Nine lanes of traffic between you and the gold bank on the far
                  side. Get across without being hit. Arrows, <kbd>W</kbd>
                  <kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>, or swipe the board.
                </p>
                <p>
                  The green frog is crossing the same road, from the same seed,
                  at the same moment &mdash; and it is not dodging. Before it
                  moves it searches the road as a block of space <em>and</em>{" "}
                  time: every square at every future moment, with each one
                  marked by when a car will be there. It then commits to a
                  timetable through gaps that have not opened yet.
                </p>
                <p className="fg-intro-note">
                  Difficulty never touches the road. All three settings put you
                  on identical traffic and change one thing: how far ahead the
                  green frog is allowed to look. On Easy that is one second, so
                  it walks into closing gaps and dies four or five times. On
                  Hard it sees the whole crossing and solves it before its first
                  hop, so beating it means beating a provably optimal route.
                  Turn on <b>What it sees</b> to watch its own input.
                </p>
                <div className="fg-over-btns">
                  <button className="fg-btn fg-btn-main" onClick={begin}>Start</button>
                </div>
              </div>
            </div>
          )}
          {hud.winner && (
            <div className="fg-over">
              <div className="fg-over-card">
                <div className={`fg-over-head fg-over-${hud.winner}`}>{result.head}</div>
                <p className="fg-over-body">{result.body}</p>
                <div className="fg-over-btns">
                  <button className="fg-btn fg-btn-main" onClick={() => setSeed(randomSeed())}>New road</button>
                  <button className="fg-btn" onClick={() => reset(seed, difficulty)}>Same road again</button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="fg-pad" role="group" aria-label="Movement">
          <button className="fg-padbtn fg-padbtn-up" onClick={() => press("up")} aria-label="Up">&uarr;</button>
          <button className="fg-padbtn fg-padbtn-left" onClick={() => press("left")} aria-label="Left">&larr;</button>
          <button className="fg-padbtn fg-padbtn-down" onClick={() => press("down")} aria-label="Down">&darr;</button>
          <button className="fg-padbtn fg-padbtn-right" onClick={() => press("right")} aria-label="Right">&rarr;</button>
          </div>

        <aside className="fg-panel fg-panel-right">
          <section className="fg-sect">
            <h2 className="fg-sect-title">Show</h2>
            <Toggle on={showRoute} set={setShowRoute} label="Its planned route" hint="The line it worked out before moving." />
            <Toggle on={showDanger} set={setShowDanger} label="What it sees" hint="Each square tinted by how soon traffic reaches it. This is the search's own input." />
          </section>
          <section className="fg-sect fg-howto">
            <h2 className="fg-sect-title">Controls</h2>
            <p className="fg-keys"><kbd>&uarr;</kbd><kbd>&larr;</kbd><kbd>&darr;</kbd><kbd>&rarr;</kbd> or <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></p>
            <p className="fg-keys fg-keys-touch">Swipe anywhere, or use the pad below.</p>
          </section>
          <section className="fg-sect fg-note">
            <p>
              Both frogs cross the same traffic from the same seed. The green one
              searches {COLS}&#215;{ROWS} squares against every future moment of
              the road and commits to a timetable. On Hard it solves the whole
              crossing before it moves, so beating it there means beating an
              optimal route.
            </p>
          </section>
        </aside>
      </div>

    </div>
  );
}

function Bar({ label, value, tone, note }) {
  return (
    <div className="fg-bar">
      <div className="fg-bar-head">
        <span className="fg-bar-label">{label}</span>
        <span className="fg-bar-note">{note}</span>
      </div>
      <div className="fg-bar-track">
        <div className={`fg-bar-fill fg-bar-${tone}`} style={{ width: `${Math.round(value * 100)}%` }} />
      </div>
    </div>
  );
}

const Row = ({ k, v }) => (
  <div className="fg-row"><span className="fg-row-k">{k}</span><span className="fg-row-v">{v}</span></div>
);

function Toggle({ on, set, label, hint }) {
  return (
    <button className={`fg-toggle${on ? " is-on" : ""}`} onClick={() => set(!on)} aria-pressed={on}>
      <span className="fg-toggle-box" aria-hidden="true" />
      <span className="fg-toggle-text">
        <span className="fg-toggle-label">{label}</span>
        <span className="fg-toggle-hint">{hint}</span>
      </span>
    </button>
  );
}

function emptyHud() {
  return {
    racing: false, winner: null, tick: 0, elapsed: 0, countdownLabel: "3",
    progress: { player: 0, ai: 0 },
    finished: { player: null, ai: null },
    deaths: { player: 0, ai: 0 },
    expanded: 0, replans: 0,
  };
}

function readHud(race) {
  const left = Math.ceil(race.countdown / TICK_HZ);
  return {
    racing: race.racing,
    winner: race.winner,
    tick: race.tick,
    elapsed: Math.max(0, race.tick - COUNTDOWN_TICKS),
    countdownLabel: left > 0 ? String(left) : "Go",
    progress: progress(race),
    finished: race.finished,
    deaths: { player: race.player.deaths, ai: race.ai.deaths },
    expanded: race.aiExpanded,
    replans: race.aiReplans,
  };
}

function describeResult(hud) {
  if (!hud.winner) return { head: "", body: "" };
  const p = hud.finished.player;
  const a = hud.finished.ai;
  if (hud.winner === "tie") {
    return { head: "Dead heat", body: `Both of you touched the bank on the same tick, at ${secs(p - COUNTDOWN_TICKS)}s.` };
  }
  if (hud.winner === "player") {
    const margin = a === null ? null : secs(a - p);
    return {
      head: "You won",
      body: margin
        ? `${secs(p - COUNTDOWN_TICKS)}s against its ${secs(a - COUNTDOWN_TICKS)}s. You beat a search by ${margin}s.`
        : `${secs(p - COUNTDOWN_TICKS)}s, and it never got there. ${hud.deaths.ai} attempts cost it the race.`,
    };
  }
  return {
    head: "It won",
    body: p === null
      ? `It crossed in ${secs(a - COUNTDOWN_TICKS)}s. You lost ${hud.deaths.player} ${hud.deaths.player === 1 ? "frog" : "frogs"} trying.`
      : `${secs(a - COUNTDOWN_TICKS)}s against your ${secs(p - COUNTDOWN_TICKS)}s.`,
  };
}

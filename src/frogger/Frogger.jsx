import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import {
  COLS, ROWS, TICK_HZ, TICK_MS, SAFE_ROWS, GOAL_ROW, START,
  carsAt,
} from "./sim.mjs";
import { dangerMap } from "./solver.mjs";
import { DIFFICULTIES, DEFAULT_DIFFICULTY, COUNTDOWN_TICKS, createRace, stepRace, progress } from "./race.mjs";
import { CELL, TILT, cellToWorld, laneZ, boardExtent, fitOrtho } from "./layout.mjs";
import "./Frogger.css";

const GOLD = 0xc8a96e;
const MINT = 0x68d391;
const ROAD = 0x0b1726;
const KERB = 0x23405f;
const BANK = 0x34402f;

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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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

    const sun = new THREE.DirectionalLight(0xfff4e2, 2.1);
    sun.position.set(-9, 16, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const { width, depth } = boardExtent();
    const sc = sun.shadow.camera;
    sc.left = -width; sc.right = width; sc.top = depth; sc.bottom = -depth;
    sc.near = 1; sc.far = 60;
    scene.add(sun);
    scene.add(new THREE.AmbientLight(0x3f5878, 1.05));
    // A cold bounce from below keeps the shadowed sides from going to black.
    scene.add(new THREE.HemisphereLight(0x8fb4d8, 0x05101d, 0.55));

    const world3 = new THREE.Group();
    scene.add(world3);

    const laneGroup = new THREE.Group();
    const carGroup = new THREE.Group();
    const routeGroup = new THREE.Group();
    const dangerGroup = new THREE.Group();
    world3.add(laneGroup, carGroup, routeGroup, dangerGroup);

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const frog = (color) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(boxGeo, new THREE.MeshStandardMaterial({
        color, roughness: 0.5, metalness: 0.04, emissive: color, emissiveIntensity: 0.22,
      }));
      body.scale.set(0.72, 0.5, 0.72);
      body.position.y = 0.25;
      body.castShadow = true;
      const head = new THREE.Mesh(boxGeo, new THREE.MeshStandardMaterial({
        color, roughness: 0.45, emissive: color, emissiveIntensity: 0.3,
      }));
      head.scale.set(0.4, 0.26, 0.34);
      head.position.set(0, 0.6, -0.24);
      head.castShadow = true;
      g.add(body, head);
      return g;
    };
    const playerMesh = frog(GOLD);
    const aiMesh = frog(MINT);
    aiMesh.children.forEach((m) => { m.material.transparent = true; m.material.opacity = 0.93; });
    world3.add(playerMesh, aiMesh);

    // One colour per lane rather than per car, so a lane reads as a stream of
    // traffic going one way instead of an assortment of boxes.
    const carMats = [0x5d7b9a, 0x7e8ea3, 0x49607d, 0x8a7a68, 0x66798f, 0x9aa6b5].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.24 }),
    );

    const state = { cars: [], danger: [], routeLine: null };

    function clear(group) {
      while (group.children.length) {
        const c = group.children.pop();
        c.geometry?.dispose?.();
        group.remove(c);
      }
    }

    function rebuild(world) {
      clear(laneGroup);
      clear(carGroup);
      clear(dangerGroup);
      state.cars = [];
      state.danger = [];

      const planeGeo = new THREE.PlaneGeometry(COLS * CELL, CELL);
      for (let row = 0; row < ROWS; row++) {
        const safe = SAFE_ROWS.has(row);
        const color = row === GOAL_ROW ? BANK : safe ? KERB : ROAD;
        const tile = new THREE.Mesh(
          planeGeo,
          new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0 }),
        );
        tile.rotation.x = -Math.PI / 2;
        tile.position.set(0, 0, laneZ(row));
        tile.receiveShadow = true;
        laneGroup.add(tile);

        if (!safe) {
          // A hairline down the middle of each lane. It is the only thing that
          // tells you a lane is a lane while nothing is driving down it.
          const dash = new THREE.Mesh(
            new THREE.PlaneGeometry(COLS * CELL, 0.025),
            new THREE.MeshBasicMaterial({ color: 0x2b4a6e, transparent: true, opacity: 0.16 }),
          );
          dash.rotation.x = -Math.PI / 2;
          dash.position.set(0, 0.012, laneZ(row));
          laneGroup.add(dash);
        }

        for (let col = 0; col < COLS; col++) {
          const cell = new THREE.Mesh(
            new THREE.PlaneGeometry(CELL * 0.98, CELL * 0.98),
            new THREE.MeshBasicMaterial({ color: 0xff5c5c, transparent: true, opacity: 0, depthWrite: false }),
          );
          cell.rotation.x = -Math.PI / 2;
          const p = cellToWorld(row, col);
          cell.position.set(p.x, 0.02, p.z);
          cell.visible = false;
          dangerGroup.add(cell);
          state.danger.push({ row, col, mesh: cell });
        }
      }

      // The far bank gets a gold lip, so the thing you are racing to is the
      // thing that looks like a finish line.
      const lip = new THREE.Mesh(
        new THREE.BoxGeometry(COLS * CELL, 0.09, 0.09),
        new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.45, metalness: 0.3 }),
      );
      lip.position.set(0, 0.05, laneZ(GOAL_ROW) - CELL / 2);
      laneGroup.add(lip);

      world.lanes.forEach((lane, row) => {
        if (lane.kind !== "road") return;
        lane.cars.forEach((car, i) => {
          const mesh = new THREE.Mesh(boxGeo, carMats[row % carMats.length]);
          mesh.scale.set(car.len * CELL * 0.9, 0.52, CELL * 0.64);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          carGroup.add(mesh);
          state.cars.push({ row, index: i, len: car.len, mesh });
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
        return new THREE.Vector3(p.x, 0.07, p.z);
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
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    resize();

    // ── the loop ──
    // A fixed timestep, because the simulation has to agree with a solver that
    // reasoned about exact ticks. Rendering interpolates on top; the physics
    // never does.
    const smooth = {
      player: { ...cellToWorld(START.row, START.col), lift: 0 },
      ai: { ...cellToWorld(START.row, START.col), lift: 0 },
    };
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
      if (race) {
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

        for (const c of state.cars) {
          const live = carsAt(race.world, c.row, race.tick)[c.index];
          if (!live) continue;
          // Cars wrap at the edge. Drawing one at its wrapped position only
          // would pop; a second copy a board-width away slides it off instead.
          const x = (live.x - (COLS - 1) / 2) * CELL + ((c.len - 1) * CELL) / 2;
          c.mesh.position.set(x > COLS / 2 ? x - COLS * CELL : x, 0.28, laneZ(c.row));
        }

        const place = (mesh, key, frogState) => {
          const target = cellToWorld(frogState.row, frogState.col);
          const s = smooth[key];
          const dx = target.x - s.x;
          const dz = target.z - s.z;
          s.x = ease(s.x, target.x, dt);
          s.z = ease(s.z, target.z, dt);
          // A hop, not a slide: lift by how far there still is to go.
          s.lift = Math.min(0.42, Math.hypot(dx, dz) * 0.55);
          mesh.position.set(s.x, s.lift, s.z);
          mesh.visible = frogState.alive;
          const facing = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? Math.PI / 2 : -Math.PI / 2) : dz > 0 ? Math.PI : 0;
          if (Math.hypot(dx, dz) > 0.02) mesh.rotation.y = facing;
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
            <h2 className="fg-sect-title">The opponent</h2>
            <div className="fg-diffs">
              {Object.values(DIFFICULTIES).map((d) => (
                <button
                  key={d.key}
                  className={`fg-diff${d.key === difficulty ? " is-on" : ""}`}
                  onClick={() => setDifficulty(d.key)}
                >
                  <span className="fg-diff-name">{d.label}</span>
                  <span className="fg-diff-h">{d.seconds.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}s lookahead</span>
                </button>
              ))}
            </div>
            <p className="fg-blurb">{diff.blurb}</p>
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
            <Row k="Horizon" v={`${diff.horizon} ticks`} />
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
          {!hud.racing && !hud.winner && (
            <div className="fg-count"><span>{hud.countdownLabel}</span></div>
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
              the road and commits to a timetable. Beating it on Perfect means
              beating an optimal route.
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

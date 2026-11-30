import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";
import { buildCar } from "./tesla/car3d";

// The car is built from its published dimensions rather than downloaded, so
// there is no loading state to show and no 600 KB to wait for: switching
// between the three is a rebuild that takes a few milliseconds.
//
// Where the camera stands, as a direction. How far along it it stands is worked
// out from the car and the shape of the panel, because a fixed distance crops
// the car the moment the panel changes size — which it does, since the card
// fills the column and the screen swaps cards.
//
// The car is built with its nose down −x, so a camera out at +x +z sees it from
// behind and from its right: the rear three-quarter the real screen parks it
// at, nose pointing away to the left. Which way round that comes out matters,
// because the Frunk and Trunk labels on this card are pinned to the left and
// right edges and have to point at the right ends of the car.
const VIEW_DIR = new THREE.Vector3(0.58, 0.25, 0.78).normalize();

export default function TeslaModel3D({ dayMode = false, model = "model3" }) {
  const mountRef = useRef(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    const scene = new THREE.Scene();
    scene.background = null;

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = dayMode ? 1.15 : 1.0;
    mount.appendChild(renderer.domElement);

    // Something for the paint to reflect.
    //
    // Car paint is not a colour, it is a mirror with a colour behind it, and a
    // metal with no environment reflects nothing at all — which is how the old
    // model came out as a flat black cut-out with a white windscreen rather
    // than as a vehicle. A studio surround (bright overhead, one hard band at
    // eye level, dark floor) is the cheapest thing that gives a panel
    // something to catch, and the band is what draws the highlight down the
    // length of the car.
    const env = (() => {
      const el = document.createElement("canvas");
      el.width = 512;
      el.height = 256;
      const g2 = el.getContext("2d");
      if (!g2) return null;
      const g = g2.createLinearGradient(0, 0, 0, 256);
      if (dayMode) {
        g.addColorStop(0, "#f4f7fb");
        g.addColorStop(0.22, "#dde4ee");
        g.addColorStop(0.3, "#ffffff");
        g.addColorStop(0.38, "#c0c9d6");
        g.addColorStop(0.52, "#8a939f");
        g.addColorStop(0.64, "#666d77");
        g.addColorStop(1, "#3d4248");
      } else {
        g.addColorStop(0, "#3a4350");
        g.addColorStop(0.26, "#242c38");
        g.addColorStop(0.33, "#6a7889");
        g.addColorStop(0.4, "#1d2430");
        g.addColorStop(0.55, "#141922");
        g.addColorStop(1, "#080a0e");
      }
      g2.fillStyle = g;
      g2.fillRect(0, 0, 512, 256);
      const tex = new THREE.CanvasTexture(el);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      const pm = new THREE.PMREMGenerator(renderer);
      pm.compileEquirectangularShader();
      const out = pm.fromEquirectangular(tex).texture;
      pm.dispose();
      tex.dispose();
      return out;
    })();
    scene.environment = env;

    // The studio surround does most of the lighting and the lamps only lift
    // it. That is not a stylistic preference: car paint is a mirror with a
    // colour behind it, and a directional lamp on a PERFECTLY FLAT panel gives
    // every point on it the same specular value at once, so the panel either
    // is not lit or blows out whole. It is why the Cybertruck's tonneau came
    // back as a solid white parallelogram at night while every curved panel
    // around it was fine — and why roughening the steel did not help.
    scene.add(new THREE.AmbientLight(0xffffff, dayMode ? 0.34 : 0.2));
    const key = new THREE.DirectionalLight(0xfff6e8, dayMode ? 0.85 : 0.6);
    key.position.set(4, 7, 5);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xbdd4ff, dayMode ? 0.34 : 0.24);
    fill.position.set(-6, 3, 2);
    scene.add(fill);
    // A rim, or a dark car on a dark panel is a silhouette of nothing.
    const rim = new THREE.DirectionalLight(0xdce8ff, dayMode ? 0.42 : 0.7);
    rim.position.set(-3, 2.5, -6);
    scene.add(rim);

    const built = buildCar(model, { dayMode });
    scene.add(built.group);

    // Frame from the car's own box rather than a bounding sphere: most of the
    // sphere around something this long and this flat is air, and fitting it
    // leaves the car sitting in the middle of a lot of nothing. Width is taken
    // across the mirrors, since they are what sticks out furthest.
    const target = new THREE.Vector3(0, built.spec.height * 0.44, 0);
    const half = new THREE.Vector3(
      built.spec.length / 2,
      built.spec.height / 2,
      built.spec.acrossMirrors / 2,
    );
    const corners = [];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          corners.push(new THREE.Vector3(sx * half.x, half.y + sy * half.y, sz * half.z));
        }
      }
    }

    const frame = () => {
      const vt = Math.tan((camera.fov * Math.PI) / 360);
      const ht = vt * camera.aspect;
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), VIEW_DIR).normalize();
      const up = new THREE.Vector3().crossVectors(VIEW_DIR, right).normalize();
      let dist = 0;
      for (const corner of corners) {
        const v = corner.clone().sub(target);
        // How far along the view axis the corner already is, plus how far back
        // the camera has to stand for the frustum to be wide (and tall) enough
        // to hold it at that depth.
        const along = v.dot(VIEW_DIR);
        dist = Math.max(dist, along + Math.abs(v.dot(right)) / ht, along + Math.abs(v.dot(up)) / vt);
      }
      camera.position.copy(VIEW_DIR).multiplyScalar(dist * 1.06).add(target);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
    };

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = built.spec.length * 0.5;
    controls.maxDistance = built.spec.length * 4;
    controls.maxPolarAngle = Math.PI / 2.04;
    // The real screen shows the car parked at a fixed three-quarter and never
    // spins it, so this does not either. Dragging still works.
    controls.autoRotate = false;
    controls.target.copy(target);

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // Watch the element, not the window. The card around this changes size
    // when the screen switches cards or a route starts, and the window never
    // hears about either.
    const onResize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      frame();
      controls.update();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);
    onResize();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      built.dispose();
      env?.dispose();
      renderer.dispose();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
    };
  }, [dayMode, model]);

  // No "drag to rotate" caption. The real car does not label its own screen,
  // and a hint floating over a Tesla's display was the single most obvious
  // tell that this was a copy rather than the thing itself.
  return <div ref={mountRef} style={{ width: "100%", height: "100%" }} />;
}

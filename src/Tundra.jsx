import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment";
import "./Tundra.css";

const MODELS = {
  truck: { label: "Truck", file: "/tundra/tundra-truck.glb", size: "4.2 MB", view: [-0.75, 0.3, 0.6], zoom: 0.74 },
  engine: { label: "Engine", file: "/tundra/tundra-engine.glb", size: "5.7 MB", view: [-0.8, 0.5, 0.55], zoom: 0.86 },
};

export default function Tundra() {
  const mountRef = useRef(null);
  const [which, setWhich] = useState("truck");
  const [progress, setProgress] = useState(0);
  const [state, setState] = useState("loading");

  useEffect(() => {
    const mount = mountRef.current;
    const { file, view, zoom } = MODELS[which];
    setState("loading");
    setProgress(0);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setState("error");
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.25;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#3a414c");
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04);
    scene.environment = env.texture;
    pmrem.dispose();
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(-4, 6, 3);
    scene.add(key);

    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 200);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    let radius = 0;
    const fit = () => {
      if (!radius) return;
      const v = THREE.MathUtils.degToRad(camera.fov / 2);
      const h = Math.atan(Math.tan(v) * camera.aspect);
      const dist = (radius / Math.sin(Math.min(v, h))) * (camera.aspect < 1 ? 0.92 : zoom);
      camera.position.set(...view).normalize().multiplyScalar(dist).add(controls.target);
      controls.minDistance = radius * 0.35;
      controls.maxDistance = dist * 2.5;
      controls.update();
    };

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = mount;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      fit();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(mount);

    let gone = false;
    const disposeModel = (root) =>
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        [].concat(o.material).forEach((m) => {
          Object.values(m).forEach((v) => v && v.isTexture && v.dispose());
          m.dispose();
        });
      });

    const draco = new DRACOLoader().setDecoderPath("/draco/");
    new GLTFLoader().setDRACOLoader(draco).load(
      file,
      (gltf) => {
        if (gone) return disposeModel(gltf.scene);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        box.getCenter(controls.target);
        radius = box.getSize(new THREE.Vector3()).length() / 2;
        const anisotropy = renderer.capabilities.getMaxAnisotropy();
        gltf.scene.traverse((o) => {
          if (o.isMesh && o.material.map) o.material.map.anisotropy = anisotropy;
        });
        scene.add(gltf.scene);
        fit();
        setState("ready");
      },
      (e) => !gone && e.total && setProgress(Math.round((e.loaded / e.total) * 100)),
      (err) => {
        console.error("GLB load error:", err);
        if (!gone) setState("error");
      }
    );

    renderer.setAnimationLoop(() => {
      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      gone = true;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      draco.dispose();
      disposeModel(scene);
      env.dispose();
      room.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      mount.removeChild(renderer.domElement);
    };
  }, [which]);

  return (
    <main className="tundra">
      <header className="tundra-bar">
        <a href="/">← Jacob Barnett</a>
        <h1>2006 Toyota Tundra, 4.7 V8</h1>
        <div role="group" aria-label="Model">
          {Object.entries(MODELS).map(([id, m]) => (
            <button key={id} type="button" aria-pressed={which === id} onClick={() => setWhich(id)}>
              {m.label} <small>{m.size}</small>
            </button>
          ))}
        </div>
      </header>
      <div className="tundra-stage">
        <div ref={mountRef} className="tundra-canvas" />
        {state !== "ready" && (
          <p className="tundra-status" role="status">
            {state === "error" ? "Could not load the model." : `Loading ${progress}%`}
          </p>
        )}
      </div>
      <footer className="tundra-note">
        Drag to rotate, scroll or pinch to zoom. Modelled in Blender with Python scripts. Many shapes and sizes are
        estimated from photos, so this is not a repair reference. Not affiliated with Toyota.
      </footer>
    </main>
  );
}

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";

export default function TeslaModel3D({ dayMode = false }) {
  const mountRef = useRef(null);
  const rendererRef = useRef(null);
  const frameRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const mount = mountRef.current;
    const W = mount.clientWidth;
    const H = mount.clientHeight;

    // Scene
    const scene = new THREE.Scene();
    scene.background = null;
    // Camera
    const camera = new THREE.PerspectiveCamera(38, W / H || 1, 0.1, 100);
    camera.position.set(3.1, 1.55, 4.1);
    // Where the camera stands, as a direction. How far along it it stands is
    // worked out from the car and the shape of the box it is being drawn in,
    // because a fixed distance crops the car the moment the panel changes
    // size -- which it now does, since the card fills the whole column.
    const VIEW_DIR = new THREE.Vector3(0.6, 0.33, 0.73).normalize();
    const target = new THREE.Vector3(0, 0.55, 0);
    // The eight corners of the car's own box, in world space. Fitting the
    // bounding SPHERE instead is a line shorter and leaves a car this flat
    // and this long sitting in the middle of a lot of nothing: the sphere's
    // radius is set by the diagonal, and most of that diagonal is air.
    let corners = [];
    const frame = () => {
      if (!corners.length) return;
      const vFov = (camera.fov * Math.PI) / 180;
      const vt = Math.tan(vFov / 2);
      const ht = vt * camera.aspect;
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), VIEW_DIR).normalize();
      const up = new THREE.Vector3().crossVectors(VIEW_DIR, right).normalize();
      let dist = 0;
      for (const c of corners) {
        const v = c.clone().sub(target);
        // How far along the view axis the corner already is, plus how far
        // back the camera has to stand for the frustum to be wide (and tall)
        // enough to hold it at that depth.
        const along = v.dot(VIEW_DIR);
        dist = Math.max(dist, along + Math.abs(v.dot(right)) / ht, along + Math.abs(v.dot(up)) / vt);
      }
      camera.position.copy(VIEW_DIR).multiplyScalar(dist * 1.05).add(target);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
    };

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(W, H);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.4;
    mount.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Something for the paint to reflect.
    //
    // The body is set to metalness 0.3 and up, and a metal with no
    // environment reflects nothing at all, which is why the car came out as
    // a flat black cut-out with a white windscreen rather than as a vehicle.
    // A studio gradient -- bright overhead, dark floor, one soft band at eye
    // level -- is the cheapest thing that gives a panel something to catch.
    scene.environment = (() => {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 128;
      const g2 = c.getContext("2d");
      if (!g2) return null;
      const g = g2.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0, dayMode ? "#ffffff" : "#2a3340");
      g.addColorStop(0.45, dayMode ? "#dfe5ec" : "#1b2230");
      g.addColorStop(0.52, dayMode ? "#aab3bf" : "#394657");
      g.addColorStop(0.62, dayMode ? "#8d96a2" : "#161b24");
      g.addColorStop(1, dayMode ? "#5f666f" : "#0b0e13");
      g2.fillStyle = g;
      g2.fillRect(0, 0, 256, 128);
      const tex = new THREE.CanvasTexture(c);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      const pm = new THREE.PMREMGenerator(renderer);
      pm.compileEquirectangularShader();
      const env = pm.fromEquirectangular(tex).texture;
      pm.dispose();
      tex.dispose();
      return env;
    })();

    // Orbit controls (drag to rotate, pinch to zoom)
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2;
    controls.maxDistance = 22;
    controls.maxPolarAngle = Math.PI / 2.05;
    // The real screen shows the car parked at a fixed three-quarter view and
    // never spins it, so this does not either. Dragging still works.
    controls.autoRotate = false;
    controls.target.set(0, 0.35, 0);
    controls.update();

    // Stop auto-rotate on user interaction
    controls.addEventListener("start", () => {
      controls.autoRotate = false;
    });

    // Lights
    scene.add(new THREE.AmbientLight(0xffffff, 0.95));

    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(5, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.width = 2048;
    key.shadow.mapSize.height = 2048;
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xaaccff, 0.5);
    fill.position.set(-5, 3, -3);
    scene.add(fill);

    // A hard rim, or a black car on a black panel is a silhouette of nothing.
    const rimLight = new THREE.DirectionalLight(0xdce8ff, 1.5);
    rimLight.position.set(-4, 3.5, -5);
    scene.add(rimLight);

    // Load GLB
    const loader = new GLTFLoader();
    loader.load(
      "/low_poly_tesla_cybertruck.glb",
      (gltf) => {
        const model = gltf.scene;

        // Center and scale the model
        const box = new THREE.Box3().setFromObject(model);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z);
        const scale = 4.2 / maxDim;

        model.scale.setScalar(scale);
        model.position.sub(center.multiplyScalar(scale));
        model.position.y = 0; // sit on ground
        const half = size.clone().multiplyScalar(scale / 2);
        const mid = new THREE.Vector3(0, half.y, 0);
        corners = [];
        for (const sx of [-1, 1]) {
          for (const sy of [-1, 1]) {
            for (const sz of [-1, 1]) {
              corners.push(new THREE.Vector3(
                mid.x + sx * half.x, mid.y + sy * half.y, mid.z + sz * half.z,
              ));
            }
          }
        }

        // Enable shadows on all meshes
        model.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            // Enhance materials
            if (child.material) {
              if (Array.isArray(child.material)) {
                child.material.forEach((m) => {
                  m.metalness = Math.max(m.metalness || 0, 0.3);
                  m.roughness = Math.min(m.roughness || 0.5, 0.6);
                });
              } else {
                child.material.metalness = Math.max(
                  child.material.metalness || 0,
                  0.3,
                );
                child.material.roughness = Math.min(
                  child.material.roughness || 0.5,
                  0.6,
                );
              }
            }
          }
        });

        scene.add(model);

        target.set(0, size.y * scale * 0.4, 0);
        controls.target.copy(target);
        frame();
        controls.update();

        setLoading(false);
      },
      (progress) => {
        // loading progress
      },
      (err) => {
        console.error("GLB load error:", err);
        setError(true);
        setLoading(false);
      },
    );

    // Animate
    const animate = () => {
      frameRef.current = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // Resize
    // Watch the element, not the window. The card around this changes size
    // when the screen switches cards or a route starts, and the window never
    // hears about either.
    const onResize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      frame();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);
    onResize();

    return () => {
      cancelAnimationFrame(frameRef.current);
      controls.dispose();
      ro.disconnect();
      scene.environment?.dispose?.();
      renderer.dispose();
      if (mount.contains(renderer.domElement))
        mount.removeChild(renderer.domElement);
    };
  }, [dayMode]);

  return (
    <div style={{ width: "100%", height: "100%", position: "relative" }}>
      <div ref={mountRef} style={{ width: "100%", height: "100%" }} />

      {loading && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
          }}
        >
          <div
            style={{
              width: 32,
              height: 32,
              border: "3px solid #333",
              borderTopColor: "#cc1111",
              borderRadius: "50%",
              animation: "spin 0.8s linear infinite",
            }}
          />
          <div
            style={{
              color: "rgba(255,255,255,0.4)",
              fontSize: "0.7rem",
              letterSpacing: "0.1em",
              fontFamily: "Rajdhani, sans-serif",
            }}
          >
            LOADING MODEL
          </div>
        </div>
      )}

      {error && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "rgba(255,255,255,0.4)",
            fontSize: "0.75rem",
            fontFamily: "Rajdhani, sans-serif",
          }}
        >
          Could not load model
        </div>
      )}

      {/* No "drag to rotate" caption. The real car does not label its own
          screen, and a gold hint over a Tesla's display was the single most
          obvious tell that this was a copy rather than the thing itself. */}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

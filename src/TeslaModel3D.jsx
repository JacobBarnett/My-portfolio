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
    const camera = new THREE.PerspectiveCamera(38, W / H, 0.1, 100);
    camera.position.set(3.1, 1.55, 4.1);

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

    // Orbit controls (drag to rotate, pinch to zoom)
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2;
    controls.maxDistance = 12;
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

        // Update controls target to model center
        controls.target.set(0, size.y * scale * 0.4, 0);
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
    const onResize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(frameRef.current);
      controls.dispose();
      window.removeEventListener("resize", onResize);
      renderer.dispose();
      if (mount.contains(renderer.domElement))
        mount.removeChild(renderer.domElement);
    };
  }, []);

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

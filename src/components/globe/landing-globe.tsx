"use client";

import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { countryLabelPoints } from "@/lib/globe/country-labels";
import { labelHitsSafeArea, landingGlobeFrame, type LandingSafeArea } from "@/lib/globe/landing-frame";
import { lngLatToSphere, outlineLinePositions } from "@/lib/globe/outline-lines";
import { pickCountry, spherePointToLngLat, type WorldCountry } from "@/lib/globe/pick-country";
import { landingGlobeWheelZooms } from "@/lib/globe/landing-wheel";
import { Starfield } from "./starfield";

const R = 1;
const SPIN_RAD_PER_SEC = 0.06;
/** Three's SphereGeometry puts u=0 at −X; our lng/lat frame puts ±180° at +Z. */
const TEXTURE_ALIGN_Y = Math.PI / 2;

function Stars() {
  const positions = useMemo(() => {
    const n = 7000;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.sin(i * 12.9898) * 43758.5453;
      const v = Math.sin(i * 78.233) * 12345.6789;
      const a = (u - Math.floor(u)) * Math.PI * 2;
      const z = (v - Math.floor(v)) * 2 - 1;
      const r = Math.sqrt(1 - z * z);
      arr.set([Math.cos(a) * r * 60, z * 60, Math.sin(a) * r * 60], i * 3);
    }
    return arr;
  }, []);
  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.22} sizeAttenuation color="#ffffff" transparent opacity={1} />
    </points>
  );
}

function MilkyWay() {
  const texture = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 120, 0, 392);
    g.addColorStop(0, "rgba(120,130,190,0)");
    g.addColorStop(0.5, "rgba(150,150,210,0.22)");
    g.addColorStop(1, "rgba(120,130,190,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 512);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  return (
    <mesh rotation={[0.5, 0, 0.9]}>
      <sphereGeometry args={[58, 32, 32]} />
      <meshBasicMaterial map={texture} side={THREE.BackSide} transparent depthWrite={false} />
    </mesh>
  );
}

function Earth({
  world,
  live,
  onPick,
  running,
  interacted,
  labelRoot,
  safeAreas,
  onReady,
}: {
  world: WorldCountry[];
  live: Set<string>;
  onPick: (code: string, name: string) => void;
  running: () => boolean;
  interacted: () => void;
  labelRoot: RefObject<HTMLDivElement | null>;
  safeAreas: LandingSafeArea[];
  onReady: () => void;
}) {
  const phone = typeof window !== "undefined" && window.innerWidth < 768;
  const [dayMap, ocean, clouds] = useLoader(THREE.TextureLoader, [
    phone ? "/globe/earth-day-2k.jpg" : "/globe/earth-day-4k.jpg",
    "/globe/earth-ocean-mask-2k.png",
    "/globe/earth-clouds-2k.png",
  ]);
  const day = useMemo(() => {
    const texture = dayMap.clone();
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  }, [dayMap]);
  const { size, camera } = useThree();
  const group = useRef<THREE.Group>(null);
  const geo = useRef<THREE.Group>(null);
  const copySafe = safeAreas[0] ?? { left: 0, top: 0, right: size.width * 0.42, bottom: size.height * 0.55 };
  const frame = landingGlobeFrame(size.width, size.height, camera.position.z, copySafe);
  const placement: [number, number, number] = [frame.x, frame.y, 0];
  const cloudMesh = useRef<THREE.Mesh>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const velocity = useRef({ x: 0, y: 0 });
  const lines = useMemo(() => outlineLinePositions(world, live, R * 1.002), [world, live]);
  useEffect(() => {
    onReady();
  }, [onReady]);

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const next = landingGlobeFrame(size.width, size.height, camera.position.z, copySafe);
    g.position.set(next.x, next.y, 0);
    g.scale.setScalar(next.scale);
    if (!drag.current) {
      g.rotation.y += velocity.current.x;
      g.rotation.x = THREE.MathUtils.clamp(g.rotation.x + velocity.current.y, -0.6, 0.6);
      velocity.current.x *= 0.94;
      velocity.current.y *= 0.94;
      if (running()) g.rotation.y += SPIN_RAD_PER_SEC * dt;
    }
    if (cloudMesh.current) cloudMesh.current.rotation.y += 0.004 * dt;
  });

  const pick = (e: { point: THREE.Vector3 }) => {
    const local = geo.current!.worldToLocal(e.point.clone());
    const { lng, lat } = spherePointToLngLat(local.x, local.y, local.z);
    const hit = pickCountry(world, lng, lat);
    if (hit) onPick(hit.code, hit.name);
  };

  return (
    <group ref={group} position={placement} rotation={[0.25, -1.2, 0]} scale={frame.scale}>
      <group ref={geo}>
        <mesh
          rotation={[0, TEXTURE_ALIGN_Y, 0]}
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY, moved: false };
            interacted();
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || !group.current) return;
            const dx = e.clientX - d.x,
              dy = e.clientY - d.y;
            if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
            group.current.rotation.y += dx * 0.005;
            group.current.rotation.x = THREE.MathUtils.clamp(group.current.rotation.x + dy * 0.005, -0.6, 0.6);
            velocity.current = { x: dx * 0.005, y: dy * 0.005 };
            d.x = e.clientX;
            d.y = e.clientY;
            interacted();
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (d && !d.moved) pick(e);
          }}
          onPointerLeave={() => (drag.current = null)}
        >
          <sphereGeometry args={[R, 96, 96]} />
          <meshPhongMaterial map={day} specularMap={ocean} specular={new THREE.Color("#3a4a5a")} shininess={18} />
        </mesh>
        <mesh ref={cloudMesh} rotation={[0, TEXTURE_ALIGN_Y, 0]} raycast={() => null}>
          <sphereGeometry args={[R * 1.012, 64, 64]} />
          <meshPhongMaterial map={clouds} transparent opacity={0.55} depthWrite={false} />
        </mesh>
        <lineSegments raycast={() => null}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[lines.other, 3]} />
          </bufferGeometry>
          <lineBasicMaterial color="#f3d5d8" transparent opacity={0.42} />
        </lineSegments>
        <lineSegments raycast={() => null}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[lines.live, 3]} />
          </bufferGeometry>
          <lineBasicMaterial color="#9dffd0" transparent opacity={0.95} />
        </lineSegments>
        <mesh scale={1.08} raycast={() => null}>
          <sphereGeometry args={[R, 64, 64]} />
          <shaderMaterial
            transparent
            side={THREE.BackSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            vertexShader={`varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`}
            fragmentShader={`varying vec3 vN; void main(){ float i = pow(0.72 - dot(vN, vec3(0.0,0.0,1.0)), 3.0); gl_FragColor = vec4(0.35,0.6,1.0,1.0) * i; }`}
          />
        </mesh>
        <CountryLabels world={world} live={live} geo={geo} root={labelRoot} safeAreas={safeAreas} />
      </group>
    </group>
  );
}

function CountryLabels({
  world,
  live,
  geo,
  root,
  safeAreas,
}: {
  world: WorldCountry[];
  live: Set<string>;
  geo: RefObject<THREE.Group | null>;
  root: RefObject<HTMLDivElement | null>;
  safeAreas: LandingSafeArea[];
}) {
  const { camera, size } = useThree();
  const labels = useMemo(() => countryLabelPoints(world, live), [world, live]);
  const nodes = useRef(new Map<string, HTMLDivElement>());

  useEffect(() => {
    const nodesNow = nodes.current;
    return () => {
      root.current?.replaceChildren();
      nodesNow.clear();
    };
  }, [root]);

  useFrame(() => {
    const group = geo.current;
    const el = root.current;
    if (!group || !el) return;
    if (nodes.current.size !== labels.length) {
      el.replaceChildren();
      nodes.current.clear();
      for (const label of labels) {
        const node = document.createElement("div");
        node.textContent = label.name;
        node.className =
          "absolute left-0 top-0 whitespace-nowrap text-[12px] font-normal tracking-[0.04em] text-[#f7f4ec] [font-family:var(--font-sans)] [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]";
        node.style.opacity = "0";
        el.appendChild(node);
        nodes.current.set(label.code, node);
      }
    }
    const placed: { x: number; y: number }[] = [];
    const camDir = camera.position.clone().normalize();
    for (const label of labels) {
      const node = nodes.current.get(label.code);
      if (!node) continue;
      const [x, y, z] = lngLatToSphere(label.lng, label.lat, R * 1.03);
      const worldPos = group.localToWorld(new THREE.Vector3(x, y, z));
      const facing = worldPos.clone().normalize().dot(camDir);
      const projected = worldPos.clone().project(camera);
      const sx = (projected.x * 0.5 + 0.5) * size.width;
      const sy = (-projected.y * 0.5 + 0.5) * size.height;
      const crowded = placed.some((p) => Math.hypot(p.x - sx, p.y - sy) < 58);
      const labelWidth = node.offsetWidth || 72;
      const labelHeight = node.offsetHeight || 16;
      const overCopy = safeAreas.some((area) => labelHitsSafeArea(sx, sy, labelWidth, labelHeight, area));
      const visible =
        facing > 0.22 &&
        projected.z < 1 &&
        !crowded &&
        !overCopy &&
        sx - labelWidth / 2 > 20 &&
        sy - labelHeight / 2 > 16 &&
        sx + labelWidth / 2 < size.width - 20 &&
        sy + labelHeight / 2 < size.height - 16;
      node.style.opacity = visible ? "1" : "0";
      if (!visible) continue;
      node.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
      placed.push({ x: sx, y: sy });
    }
  });

  return null;
}

function Zoom({ interacted }: { interacted: () => void }) {
  const { camera, gl } = useThree();
  useEffect(() => {
    const el = gl.domElement;
    const onWheel = (e: WheelEvent) => {
      if (!landingGlobeWheelZooms(e)) return;
      e.preventDefault();
      camera.position.z = THREE.MathUtils.clamp(camera.position.z + e.deltaY * 0.002, 2.2, 5);
      interacted();
    };
    let pinch: { distance: number; z: number } | null = null;
    const touchDistance = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { distance: touchDistance(e), z: camera.position.z };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      camera.position.z = THREE.MathUtils.clamp((pinch.z * pinch.distance) / touchDistance(e), 2.2, 5);
      interacted();
    };
    const onTouchEnd = () => {
      pinch = null;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
    };
  }, [camera, gl, interacted]);
  return null;
}

export default function LandingGlobe(props: {
  world: WorldCountry[];
  live: Set<string>;
  onPick: (code: string, name: string) => void;
  running: () => boolean;
  interacted: () => void;
  active: boolean;
  safeAreas: LandingSafeArea[];
  onReady: () => void;
}) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const onVis = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  const phone = typeof window !== "undefined" && window.innerWidth < 768;
  const labelRoot = useRef<HTMLDivElement>(null);
  return (
    <div className="atlas-landing-globe absolute inset-0">
      <Starfield />
      <Canvas
        className="relative z-[1] h-full w-full"
        style={{ touchAction: "pan-y" }}
        camera={{ position: [0, 0, phone ? 4.05 : 3.45], fov: 40 }}
        dpr={[1, phone ? 1.5 : 2]}
        frameloop={visible && props.active ? "always" : "never"}
        gl={{ antialias: true, alpha: true }}
      >
        <ambientLight intensity={0.35} />
        <directionalLight position={[5, 2, 3]} intensity={2.2} />
        <Stars />
        <MilkyWay />
        <Earth
          world={props.world}
          live={props.live}
          onPick={props.onPick}
          running={props.running}
          interacted={props.interacted}
          labelRoot={labelRoot}
          safeAreas={props.safeAreas}
          onReady={props.onReady}
        />
        <Zoom interacted={props.interacted} />
      </Canvas>
      <div ref={labelRoot} className="pointer-events-none absolute inset-0 z-[2] overflow-hidden" />
    </div>
  );
}

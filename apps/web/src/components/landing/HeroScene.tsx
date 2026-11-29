"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { AdditiveBlending, NormalBlending, BufferAttribute, BufferGeometry, Color, type Group, type ShaderMaterial } from "three";
import { sceneState } from "./sceneState";

const PALETTE = ["#eef3fb", "#eef3fb", "#d9e6ff", "#9fe6ff", "#33d1ff", "#33d1ff", "#1fa8d6"];
/* Light mode: additive white would vanish on a pale page, so use deeper steps of the same blue with normal blending */
const PALETTE_LIGHT = ["#0a7fae", "#0a7fae", "#1fa8d6", "#33d1ff", "#33d1ff", "#0b5f86", "#16405c"];

/** Sphere radius in world units (before the group's scale). */
const R = 1.25;

/**
 * A particle sphere: most points on an even (Fibonacci) shell so the round silhouette reads
 * cleanly, the rest as a soft inner volume for depth. Each point also gets an "expanded"
 * target (scroll morph: the sphere breathes out and scatters), a random seed and a "tail"
 * flag for the drifting streams.
 */
function buildSphere(count: number, palette: string[] = PALETTE) {
  const pos = new Float32Array(count * 3);
  const sph = new Float32Array(count * 3);
  const rnd = new Float32Array(count);
  const tail = new Float32Array(count);
  const col = new Float32Array(count * 3);
  const c = new Color();
  const golden = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < count; i++) {
    // even direction on the unit sphere
    const y = 1 - ((i + 0.5) / count) * 2;
    const ring = Math.sqrt(1 - y * y);
    const th = golden * i;
    const dx = Math.cos(th) * ring;
    const dz = Math.sin(th) * ring;

    const onShell = Math.random() < 0.78;
    const r = onShell ? R * (0.97 + Math.random() * 0.05) : R * Math.cbrt(Math.random()) * 0.92;
    pos[i * 3] = dx * r;
    pos[i * 3 + 1] = y * r;
    pos[i * 3 + 2] = dz * r;

    // scroll target: a larger, looser shell
    const r2 = R * (1.35 + Math.random() * 0.45);
    sph[i * 3] = dx * r2;
    sph[i * 3 + 1] = y * r2;
    sph[i * 3 + 2] = dz * r2;

    rnd[i] = Math.random();
    tail[i] = Math.random() < 0.07 ? 1 : 0;
    c.set(palette[Math.floor(Math.random() * palette.length)]);
    col.set([c.r, c.g, c.b], i * 3);
  }

  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("aSphere", new BufferAttribute(sph, 3));
  g.setAttribute("aRand", new BufferAttribute(rnd, 1));
  g.setAttribute("aTail", new BufferAttribute(tail, 1));
  g.setAttribute("aColor", new BufferAttribute(col, 3));
  return g;
}

/* Ashima 3D simplex noise (MIT) */
const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const VERT = /* glsl */ `
uniform float uTime, uMorph, uIntro, uSize, uPixelRatio, uMotion;
attribute vec3 aSphere; attribute float aRand; attribute float aTail; attribute vec3 aColor;
varying vec3 vColor; varying float vAlpha;
${NOISE}
void main(){
  float t = uTime * uMotion;
  vec3 p = mix(position, aSphere, smoothstep(0.0, 1.0, uMorph));
  // flowing noise field
  vec3 q = p * 1.35 + vec3(0.0, 0.0, t * 0.22);
  vec3 dir = vec3(snoise(q), snoise(q + vec3(5.2, 1.3, 2.7)), snoise(q + vec3(9.1, 4.6, 7.3)));
  float amp = 0.018 + 0.24 * uMorph + 0.02 * aRand; // calm at rest so the shape reads; scatters on scroll
  p += dir * amp;
  // drifting streams that peel off to the side and fade (the "smear" in the reference)
  float tp = fract(t * 0.07 * (0.55 + aRand) + aRand * 9.0);
  p.x += aTail * tp * (1.9 + aRand);
  p.y += aTail * tp * 0.35 * sin(aRand * 31.0 + t * 0.4);
  p.z += aTail * tp * 0.6 * cos(aRand * 17.0);
  // intro: gather in from a scattered cloud
  vec3 scattered = p * 2.6 + dir * 1.8;
  p = mix(scattered, p, smoothstep(0.0, 1.0, uIntro));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPixelRatio * (0.55 + aRand * 0.9) / -mv.z;
  float twinkle = 0.78 + 0.22 * snoise(vec3(aRand * 40.0, t * 0.6, 0.0));
  vAlpha = twinkle * (1.0 - aTail * tp) * (0.35 + 0.65 * uIntro);
  vColor = aColor;
}`;

const FRAG = /* glsl */ `
varying vec3 vColor; varying float vAlpha;
void main(){
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.05, d);
  gl_FragColor = vec4(vColor, a * vAlpha);
}`;

function SpherePoints({ reduced, count, light }: { reduced: boolean; count: number; light: boolean }) {
  const group = useRef<Group>(null);
  const mat = useRef<ShaderMaterial>(null);
  const { gl } = useThree();
  const geometry = useMemo(() => buildSphere(count, light ? PALETTE_LIGHT : PALETTE), [count, light]);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uMorph: { value: 0 },
      uIntro: { value: 0 },
      uSize: { value: 22 },
      uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
      uMotion: { value: reduced ? 0.15 : 1 },
    }),
    [gl, reduced],
  );

  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((state, dt) => {
    const g = group.current;
    const m = mat.current;
    if (!g || !m) return;
    const k = 1 - Math.pow(0.002, dt);
    m.uniforms.uTime.value = state.clock.elapsedTime;
    m.uniforms.uIntro.value += (sceneState.intro - m.uniforms.uIntro.value) * k;
    m.uniforms.uMorph.value += (sceneState.scroll - m.uniforms.uMorph.value) * k;

    const spin = reduced ? 0 : state.clock.elapsedTime * 0.12; // slow continuous turn
    g.rotation.y += (sceneState.px * 0.5 + spin + sceneState.scroll * Math.PI - g.rotation.y) * k;
    g.rotation.x += (sceneState.py * 0.25 - g.rotation.x) * k;
    const y = -1.35 * (1 - sceneState.rise);
    g.position.y += (y - g.position.y) * k;
    // On wide screens it rests a little right of centre so it doesn't sit behind the headline, then centres as it rises
    const wide = state.viewport.width / state.viewport.height > 1.2;
    const x = wide ? 0.6 * (1 - sceneState.rise) : 0;
    g.position.x += (x - g.position.x) * k;
    // ~2.1 world units wide at scale 1: keep it within 80% of the visible width on narrow screens
    // Capped so the sphere never exceeds 80% of the visible width or 92% of the height
    const want = (0.7 + 0.1 * sceneState.rise) * 1.5;
    const s = Math.min(want, (0.8 * state.viewport.width) / (2 * R), (0.92 * state.viewport.height) / (2 * R));
    g.scale.setScalar(g.scale.x + (s - g.scale.x) * k);
  });

  return (
    <group ref={group} scale={1.05}>
      <points geometry={geometry}>
        <shaderMaterial ref={mat} vertexShader={VERT} fragmentShader={FRAG} uniforms={uniforms} transparent depthWrite={false} blending={light ? NormalBlending : AdditiveBlending} key={light ? "l" : "d"} />
      </points>
    </group>
  );
}

/**
 * Particle sphere with a flowing noise field and drifting streams. Scroll makes it breathe
 * out and scatter (see Landing.tsx). Pauses when off-screen.
 */
export default function HeroScene({ onReady, light = false }: { onReady?: () => void; light?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [count, setCount] = useState(18000);

  useEffect(() => {
    setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    setCount(window.innerWidth < 768 ? 10000 : 18000);
    const el = host.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={host} className="kl-scene" aria-hidden>
      <Canvas onCreated={() => requestAnimationFrame(() => onReady?.())} dpr={[1, 2]} frameloop={visible ? "always" : "never"} camera={{ position: [0, 0, 5], fov: 35 }} gl={{ antialias: false, alpha: true, powerPreference: "high-performance" }}>
        <SpherePoints reduced={reduced} count={count} light={light} key={count} />
      </Canvas>
    </div>
  );
}

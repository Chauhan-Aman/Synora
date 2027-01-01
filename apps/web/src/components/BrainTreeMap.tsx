// @ts-nocheck
import React, { useEffect, useRef, useMemo } from "react";
import * as THREE from "three";

interface GraphNode {
  id: string;
  name: string;
  group: "artifact" | "topic" | "entity";
  entityType?: string;
  degree?: number;
  details?: string;
  sourceUrl?: string;
}
interface GraphLink {
  source: string | GraphNode;
  target: string | GraphNode;
  kind?: "topic" | "entity" | "semantic";
  similarity?: number;
}
interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
  meta?: Record<string, any>;
}
interface BrainTreeMapProps {
  graphData: GraphData;
  onNodeClick?: (node: GraphNode) => void;
  selectedNodeId?: string;
  width?: number;
  height?: number;
}

// ─── Layout ───────────────────────────────────────────────────────────────────

const LEVEL_H = 115;
const BASE_R  = 135;

function buildAdj(nodes: GraphNode[], links: GraphLink[]) {
  const adj = new Map<string, Set<string>>();
  nodes.forEach(n => adj.set(n.id, new Set()));
  links.forEach(l => {
    const s = typeof l.source === "string" ? l.source : l.source.id;
    const t = typeof l.target === "string" ? l.target : l.target.id;
    adj.get(s)?.add(t); adj.get(t)?.add(s);
  });
  return adj;
}

interface PNode { node: GraphNode; x: number; y: number; z: number; depth: number; childIds: string[]; parentId?: string; }

function layout(nodes: GraphNode[], links: GraphLink[]): Map<string, PNode> {
  if (!nodes.length) return new Map();
  const adj = buildAdj(nodes, links);
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const out = new Map<string, PNode>();

  const root = nodes
    .filter(n => n.group === "artifact")
    .sort((a, b) => (adj.get(b.id)?.size ?? 0) - (adj.get(a.id)?.size ?? 0))[0] ?? nodes[0];

  const visited = new Set<string>();
  const q: { id: string; depth: number; parentId?: string }[] = [{ id: root.id, depth: 0 }];
  while (q.length) {
    const { id, depth, parentId } = q.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const p: PNode = { node: nodeMap.get(id)!, x: 0, y: 0, z: 0, depth, childIds: [], parentId };
    out.set(id, p);
    if (parentId) out.get(parentId)?.childIds.push(id);
    for (const nId of adj.get(id) ?? []) {
      if (!visited.has(nId)) q.push({ id: nId, depth: depth + 1, parentId: id });
    }
  }

  let orphanIdx = 0;
  const orphanCount = Math.max(1, nodes.filter(n => !visited.has(n.id)).length);
  nodes.forEach(n => {
    if (!visited.has(n.id)) {
      const ang = (orphanIdx / orphanCount) * Math.PI * 2;
      out.set(n.id, {
        node: n,
        x: (BASE_R * 2.1) * Math.cos(ang),
        y: LEVEL_H,
        z: (BASE_R * 2.1) * Math.sin(ang),
        depth: 1,
        childIds: []
      });
      orphanIdx++;
    }
  });

  function leaves(id: string): number {
    const p = out.get(id)!;
    return p.childIds.length === 0 ? 1 : p.childIds.reduce((a, c) => a + leaves(c), 0);
  }
  function place(id: string, a0: number, a1: number, d: number) {
    const p   = out.get(id)!;
    const ang = (a0 + a1) / 2;
    const r   = d > 0 ? BASE_R + (d - 1) * 85 : 0;
    p.x = r * Math.cos(ang);
    p.z = r * Math.sin(ang);
    p.y = d * LEVEL_H;
    if (!p.childIds.length) return;
    const total = p.childIds.reduce((a, c) => a + leaves(c), 0);
    let ptr = a0;
    p.childIds.forEach(c => {
      const frac = leaves(c) / total;
      place(c, ptr, ptr + frac * (a1 - a0), d + 1);
      ptr += frac * (a1 - a0);
    });
  }
  place(root.id, 0, Math.PI * 2, 0);
  return out;
}

// ─── Colors & Sprites ────────────────────────────────────────────────────────

const COLORS: Record<string, { sphere: string; border: string }> = {
  artifact: { sphere: "#10b981", border: "#6ee7b7" },
  topic:    { sphere: "#8b5cf6", border: "#c4b5fd" },
  entity:   { sphere: "#3b82f6", border: "#93c5fd" },
};

function makeSprite(text: string, border: string, worldH: number): THREE.Sprite {
  const label = text.length > 26 ? text.slice(0, 24) + "…" : text;
  const fontSize = 26;
  const padX = 20;
  const H = 56;
  const measureCv = document.createElement("canvas");
  const mCtx = measureCv.getContext("2d")!;
  mCtx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
  const W = Math.max(100, Math.ceil(mCtx.measureText(label).width) + padX * 2);

  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d")!;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "rgba(8,10,22,0.88)";
  ctx.beginPath(); ctx.roundRect(3, 3, W - 6, H - 6, 12); ctx.fill();
  ctx.strokeStyle = border; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(3, 3, W - 6, H - 6, 12); ctx.stroke();
  ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = "#f8fafc"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(label, W / 2, H / 2 + 1);

  const texture = new THREE.CanvasTexture(cv);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0, depthWrite: false })
  );
  sprite.scale.set(worldH * (W / H), worldH, 1);
  return sprite;
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj: any) => {
    if (obj.geometry) {
      obj.geometry.dispose();
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m: any) => {
        if (m.map) m.map.dispose();
        m.dispose();
      });
    }
  });
}

function seededOffset(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return ((h % 1000) / 1000) * 2 - 1;
}

// ─── Component ────────────────────────────────────────────────────────────────

const BrainTreeMap: React.FC<BrainTreeMapProps> = ({ graphData, onNodeClick, selectedNodeId, width = 800, height = 600 }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef(selectedNodeId);
  const clickRef = useRef(onNodeClick);
  const sizeRef = useRef({ width, height });

  useEffect(() => { selectedRef.current = selectedNodeId; }, [selectedNodeId]);
  useEffect(() => { clickRef.current = onNodeClick; }, [onNodeClick]);
  useEffect(() => { sizeRef.current = { width, height }; }, [width, height]);

  // Stable content signature prevents unnecessary scene rebuilds when parent re-renders
  const graphSignature = useMemo(() => {
    const nodes = graphData?.nodes || [];
    const links = graphData?.links || [];
    const nKey = nodes.map(n => `${n.id}:${n.group}:${n.name}:${n.degree ?? 0}`).sort().join("|");
    const lKey = links.map(l => {
      const s = typeof l.source === "string" ? l.source : l.source.id;
      const t = typeof l.target === "string" ? l.target : l.target.id;
      return `${s}-${t}-${l.kind || "e"}`;
    }).sort().join("|");
    return `${nKey}#${lKey}`;
  }, [graphData]);

  const positions = useMemo(() => layout(graphData.nodes, graphData.links), [graphSignature]);

  // Persistent Three.js engine refs (created ONCE, never torn down on resize or filter changes)
  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    contentGroup: THREE.Group;
    ptT: THREE.PointLight;
    ring: THREE.Mesh;
    spheres: Map<string, THREE.Mesh>;
    labels: Map<string, THREE.Sprite>;
    lines: THREE.Line[];
    parts: THREE.Points[];
    defaultFocusY: number;
    setTargetFocusRadius: (r: number) => void;
    resetFocusIfNeeded: () => void;
  } | null>(null);

  // 1. Initialize WebGLRenderer & animation loop ONCE
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const w = Math.max(1, sizeRef.current.width);
    const h = Math.max(1, sizeRef.current.height);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070812);
    scene.fog = new THREE.FogExp2(0x070812, 0.00075);

    const camera = new THREE.PerspectiveCamera(50, w / h, 0.5, 8000);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    el.appendChild(renderer.domElement);

    // Static lights & backdrop
    scene.add(new THREE.AmbientLight(0xffffff, 0.25));
    const dir = new THREE.DirectionalLight(0xa78bfa, 0.9);
    dir.position.set(80, 300, 80);
    scene.add(dir);
    const ptR = new THREE.PointLight(0xf59e0b, 3, 280);
    ptR.position.set(0, 0, 0);
    scene.add(ptR);
    const ptT = new THREE.PointLight(0x10b981, 1.2, 420);
    ptT.position.set(0, 220, 0);
    scene.add(ptT);

    const starCount = 1400;
    const sp = new Float32Array(starCount * 3);
    for (let i = 0; i < sp.length; i++) sp[i] = (Math.random() - 0.5) * 3000;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.9, transparent: true, opacity: 0.16 }));
    scene.add(stars);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(18, 64, 48),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.06, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -1;
    scene.add(ring);

    const contentGroup = new THREE.Group();
    scene.add(contentGroup);

    // Camera orbit state
    const initR = Math.max(520, BASE_R * 4.4);
    let theta = 0.35, phi = 0.65, radius = initR;
    let tTheta = theta, tPhi = phi, tRadius = initR;
    const curFocus = new THREE.Vector3(0, 90, 0);
    const tgtFocus = new THREE.Vector3(0, 90, 0);

    const engine = {
      renderer,
      scene,
      camera,
      contentGroup,
      ptT,
      ring,
      spheres: new Map<string, THREE.Mesh>(),
      labels: new Map<string, THREE.Sprite>(),
      lines: [] as THREE.Line[],
      parts: [] as THREE.Points[],
      defaultFocusY: 90,
      setTargetFocusRadius: (r: number) => { tRadius = r; },
      resetFocusIfNeeded: () => {
        if (!selectedRef.current) {
          tgtFocus.set(0, engine.defaultFocusY, 0);
        }
      },
    };
    engineRef.current = engine;

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2(-9999, -9999);
    let isDrag = false, lx = 0, ly = 0, dragDist = 0, animId = 0;
    let lastSelId: string | undefined = undefined;
    const clock = new THREE.Clock();

    const tick = () => {
      animId = requestAnimationFrame(tick);
      const t = clock.getElapsedTime();

      const selId = selectedRef.current;
      if (selId && engine.spheres.has(selId)) {
        const selObj = engine.spheres.get(selId)!;
        tgtFocus.set(selObj.position.x, selObj.userData.targetY, selObj.position.z);
        if (selId !== lastSelId && tRadius > 290 && !isDrag) {
          tRadius = 290;
        }
      } else {
        tgtFocus.set(0, engine.defaultFocusY, 0);
      }
      lastSelId = selId;

      curFocus.lerp(tgtFocus, 0.06);

      if (!isDrag && !selId) tTheta += 0.00018;
      theta  += (tTheta - theta)   * 0.08;
      phi    += (tPhi   - phi)     * 0.08;
      radius += (tRadius - radius) * 0.08;

      camera.position.set(
        curFocus.x + radius * Math.sin(phi) * Math.cos(theta),
        curFocus.y + radius * Math.cos(phi),
        curFocus.z + radius * Math.sin(phi) * Math.sin(theta)
      );
      camera.lookAt(curFocus);

      engine.spheres.forEach((sphere, nid) => {
        const ud = sphere.userData;
        const mat = sphere.material as THREE.MeshPhongMaterial;
        if (mat.opacity < 0.94) mat.opacity = Math.min(0.94, mat.opacity + 0.04);
        sphere.position.y = ud.targetY;

        const glow = sphere.children[0] as THREE.Mesh;
        if (glow) {
          const sel = nid === selId;
          (glow.material as THREE.MeshBasicMaterial).opacity = sel
            ? 0.28 + Math.sin(t * 3.2) * 0.1
            : 0.07 + Math.sin(t * 1.3 + ud.phase) * 0.02;
          sphere.scale.setScalar(sel ? 1.2 + Math.sin(t * 2.5) * 0.05 : 1);
        }
      });

      engine.labels.forEach((sp, nid) => {
        const ud = sp.userData;
        const mat = sp.material as THREE.SpriteMaterial;
        if (mat.opacity < 0.92) mat.opacity = Math.min(0.92, mat.opacity + 0.04);
        const sphere = engine.spheres.get(nid);
        if (sphere) {
          const r = sphere.userData.r as number;
          const offset = ud.isRoot ? -(r + 10) : (r + 9);
          sp.position.set(sphere.position.x, sphere.position.y + offset, sphere.position.z);
        }
      });

      engine.lines.forEach(l => {
        const m = l.material as THREE.LineBasicMaterial;
        const maxOp = m.userData?.targetOpacity ?? 0.36;
        if (m.opacity < maxOp) m.opacity = Math.min(m.opacity + 0.015, maxOp);
      });

      // Smooth linear interpolation between pre-sampled points (no discrete snapping)
      engine.parts.forEach(p => {
        const ud = p.userData;
        const m = p.material as THREE.PointsMaterial;
        if (m.opacity < 0.72) m.opacity = Math.min(0.72, m.opacity + 0.02);
        ud.t = (ud.t + ud.speed) % 1;
        const pts: THREE.Vector3[] = ud.pts;
        const maxIdx = pts.length - 1;
        const attr = p.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < ud.count; i++) {
          const pos = ((ud.t + i / ud.count) % 1) * maxIdx;
          const idx = Math.floor(pos);
          const frac = pos - idx;
          const a = pts[idx];
          const b = pts[Math.min(maxIdx, idx + 1)];
          attr.setXYZ(
            i,
            a.x + (b.x - a.x) * frac,
            a.y + (b.y - a.y) * frac,
            a.z + (b.z - a.z) * frac,
          );
        }
        attr.needsUpdate = true;
      });

      (ring.material as THREE.MeshBasicMaterial).opacity = 0.05 + Math.sin(t * 1.2) * 0.02;
      renderer.render(scene, camera);
    };
    tick();

    const onDown = (e: PointerEvent) => {
      isDrag = true;
      dragDist = 0;
      lx = e.clientX;
      ly = e.clientY;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      if (!isDrag) return;
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      dragDist += Math.hypot(dx, dy);
      tTheta -= dx * 0.005;
      tPhi += dy * 0.005;
      tPhi = Math.max(0.08, Math.min(Math.PI * 0.88, tPhi));
      lx = e.clientX;
      ly = e.clientY;
    };
    const onUp = () => {
      isDrag = false;
      if (dragDist > 6) return;
      raycaster.setFromCamera(mouse, camera);
      const hits = raycaster.intersectObjects([...engine.spheres.values()]);
      if (hits.length) {
        clickRef.current?.(hits[0].object.userData.node as GraphNode);
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      tRadius = Math.max(160, Math.min(1500, tRadius + e.deltaY * 0.6));
    };

    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      cancelAnimationFrame(animId);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      disposeObject3D(contentGroup);
      disposeObject3D(stars);
      disposeObject3D(ring);
      renderer.dispose();
      if (el.contains(renderer.domElement)) el.removeChild(renderer.domElement);
      engineRef.current = null;
    };
  }, []);

  // 2. Smooth lightweight resize (never tears down WebGL context!)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || width <= 0 || height <= 0) return;
    engine.camera.aspect = width / height;
    engine.camera.updateProjectionMatrix();
    engine.renderer.setSize(width, height, false);
  }, [width, height]);

  // 3. Rebuild ONLY graph meshes when graphSignature actually changes (with full GPU disposal)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    disposeObject3D(engine.contentGroup);
    engine.contentGroup.clear();
    engine.spheres.clear();
    engine.labels.clear();
    engine.lines = [];
    engine.parts = [];

    if (!positions.size) return;

    const maxD = Math.max(...[...positions.values()].map(p => p.depth));
    const treeH = maxD * LEVEL_H;
    engine.defaultFocusY = treeH * 0.32;
    engine.ptT.position.set(0, treeH, 0);
    engine.resetFocusIfNeeded();

    const isDense = positions.size > 30;

    [...positions.values()].forEach(({ node, x, y, z, depth }) => {
      const c = COLORS[node.group] ?? COLORS.entity;
      const isRoot = depth === 0;
      const col = isRoot ? "#f59e0b" : c.sphere;
      const border = isRoot ? "#fcd34d" : c.border;
      const degBoost = Math.min(3.5, Math.max(0, ((node.degree ?? 1) - 1) * 0.6));
      const r = isRoot ? 10.5 : Math.max(4.5, 7.8 - depth * 1.0) + degBoost;
      const phase = (seededOffset(node.id) + 1) * Math.PI;

      const mat = new THREE.MeshPhongMaterial({
        color: new THREE.Color(col),
        emissive: new THREE.Color(col),
        emissiveIntensity: isRoot ? 0.85 : 0.25,
        shininess: 90,
        transparent: true,
        opacity: 0.15,
      });
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 18), mat);
      sphere.position.set(x, y, z);
      sphere.userData = { node, targetY: y, phase, r, isRoot };
      engine.contentGroup.add(sphere);
      engine.spheres.set(node.id, sphere);

      sphere.add(new THREE.Mesh(
        new THREE.SphereGeometry(r * 1.85, 12, 12),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(col),
          transparent: true,
          opacity: 0.05,
          side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      ));

      const worldH = node.group === "artifact" ? 8.8 : isDense ? 6.2 : 7.4;
      const sp = makeSprite(node.name, border, worldH);
      sp.position.set(x, y + (isRoot ? -(r + 10) : r + 9), z);
      sp.userData = { nodeId: node.id, isRoot };
      engine.contentGroup.add(sp);
      engine.labels.set(node.id, sp);
    });

    graphData.links.forEach(l => {
      const si = typeof l.source === "string" ? l.source : l.source.id;
      const ti = typeof l.target === "string" ? l.target : l.target.id;
      const s = positions.get(si), t = positions.get(ti);
      if (!s || !t) return;
      const isSemantic = l.kind === "semantic";
      const sim = typeof l.similarity === "number" ? l.similarity : 0.75;
      const bx = seededOffset(`${si}:${ti}:x`) * 22;
      const bz = seededOffset(`${si}:${ti}:z`) * 22;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(s.x, s.y, s.z),
        new THREE.Vector3((s.x + t.x) / 2 + bx, (s.y + t.y) / 2 + (isSemantic ? 28 : 14), (s.z + t.z) / 2 + bz),
        new THREE.Vector3(t.x, t.y, t.z)
      );
      const pts = curve.getPoints(32);
      const lGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const targetOpacity = isSemantic ? Math.min(0.75, 0.35 + (sim - 0.65) * 1.2) : 0.36;
      const lineMat = new THREE.LineBasicMaterial({
        color: isSemantic ? 0x14b8a6 : 0x6366f1,
        transparent: true,
        opacity: 0.1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      lineMat.userData = { targetOpacity };
      const line = new THREE.Line(lGeo, lineMat);
      engine.contentGroup.add(line);
      engine.lines.push(line);

      const pc = isSemantic ? 4 : 5;
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pc * 3), 3));
      const part = new THREE.Points(
        pGeo,
        new THREE.PointsMaterial({
          color: isSemantic ? 0x5eead4 : 0xa78bfa,
          size: isSemantic ? 2.6 : 2.3,
          transparent: true,
          opacity: 0.15,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      part.userData = { pts, t: Math.random(), speed: (isSemantic ? 0.0005 : 0.0006) + Math.random() * 0.0004, count: pc };
      engine.contentGroup.add(part);
      engine.parts.push(part);
    });
  }, [graphSignature, positions]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} style={{ width: "100%", height: "100%", cursor: "grab" }} className="rounded-xl overflow-hidden select-none" />
      {!graphData.nodes.length && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-synora-text-secondary gap-4 pointer-events-none">
          <div className="text-5xl">🌱</div>
          <p className="text-sm">No nodes match the current graph filters</p>
          <p className="text-xs opacity-60">Toggle Shared only or add documents to expand your brain map</p>
        </div>
      )}
    </div>
  );
};

export default BrainTreeMap;

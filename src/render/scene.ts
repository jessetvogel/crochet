import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import type { Expanded } from '../pattern/expand';
import { buildGraph, type Graph } from '../model/graph';
import { SolveClient } from '../model/client';
import { PieceModel } from './mesh';

export interface PieceInput {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  stuffed: boolean;
  /** Last valid model (null if the pattern never parsed). */
  model: Expanded | null;
  /** The pattern currently has errors, so the model is out of date. */
  stale: boolean;
}

export interface ViewSettings {
  animate: boolean;
  grid: boolean;
}

interface Entry {
  piece: PieceModel;
  client: SolveClient;
  model: Expanded | null;
  graph: Graph | null;
  shownGraph: Graph | null;
  stuffed: boolean;
  /** Positions in local coordinates are available. */
  ready: boolean;
  visible: boolean;
}

const GAP = 3;

export class Viewer {
  private renderer: THREE.WebGLRenderer;
  private labels: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private light: THREE.DirectionalLight;
  private entries = new Map<string, Entry>();
  private order: string[] = [];
  private settings: ViewSettings = { animate: false, grid: false };
  private frame = 0;
  private userMoved = false;
  private resizeObserver: ResizeObserver;
  /** Called while any piece is solving (true) or when all are settled (false). */
  onBusy: ((busy: boolean) => void) | null = null;
  private busy = new Set<string>();

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.append(this.renderer.domElement);

    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = 'label-layer';
    container.append(this.labels.domElement);

    this.scene.background = new THREE.Color('#f3efe8');
    this.scene.fog = new THREE.Fog('#f3efe8', 60, 160);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 2000);
    this.camera.position.set(0, 14, 34);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 5, 0);
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => (this.userMoved = true));

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb8a890, 1.6));
    this.light = new THREE.DirectionalLight(0xffffff, 1.8);
    this.light.position.set(12, 30, 18);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048);
    this.light.shadow.radius = 6;
    this.light.shadow.bias = -0.0005;
    this.scene.add(this.light, this.light.target);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(-20, 10, -15);
    this.scene.add(fill);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.12 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    // One small square per stitch, a darker line every 10 stitches.
    const minor = new THREE.GridHelper(120, 120, 0xe2dbcf, 0xe2dbcf);
    minor.position.y = 0.002;
    const major = new THREE.GridHelper(120, 12, 0xcfc5b5, 0xcfc5b5);
    major.position.y = 0.004;
    this.scene.add(minor, major);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  private resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    // Hidden (e.g. the other tab on phones): keep the old size.
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.userMoved) {
      const box = this.sceneBox();
      if (!box.isEmpty()) this.fit(box);
    }
    this.requestRender();
  }

  requestRender() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const moving = this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.labels.render(this.scene, this.camera);
      if (moving) this.requestRender();
    });
  }

  setSettings(s: ViewSettings) {
    this.settings = { ...s };
    for (const e of this.entries.values()) e.piece.setGridVisible(s.grid);
    this.requestRender();
  }

  update(pieces: PieceInput[]) {
    const ids = new Set(pieces.map((p) => p.id));
    for (const [id, e] of this.entries) {
      if (!ids.has(id)) {
        e.client.dispose();
        e.piece.dispose();
        this.entries.delete(id);
        this.setBusy(id, false);
      }
    }
    this.order = pieces.map((p) => p.id);

    for (const p of pieces) {
      let e = this.entries.get(p.id);
      if (!e) {
        const piece = new PieceModel();
        piece.setGridVisible(this.settings.grid);
        this.scene.add(piece.group);
        e = { piece, client: new SolveClient(), model: null, graph: null, shownGraph: null, stuffed: p.stuffed, ready: false, visible: p.visible };
        this.entries.set(p.id, e);
      }
      e.piece.setName(p.name);
      e.piece.setBaseColor(p.color);
      e.piece.setStale(p.stale);
      e.visible = p.visible;
      e.piece.setVisible(p.visible && e.ready);

      const modelChanged = p.model !== e.model;
      if (modelChanged || p.stuffed !== e.stuffed) {
        e.model = p.model;
        e.stuffed = p.stuffed;
        if (modelChanged) e.graph = p.model ? buildGraph(p.model) : null;
        this.solve(p.id, e);
      }
    }
    this.layout();
  }

  private solve(id: string, e: Entry) {
    const graph = e.graph;
    if (!graph) {
      e.client.cancel();
      e.ready = false;
      e.shownGraph = null;
      e.piece.setVisible(false);
      this.setBusy(id, false);
      return;
    }
    this.setBusy(id, true);
    const show = (pos: Float32Array) => {
      if (e.shownGraph !== graph) {
        e.piece.setGraph(graph);
        e.shownGraph = graph;
      }
      e.piece.setPositions(pos);
      if (!e.ready) {
        e.ready = true;
        e.piece.setVisible(e.visible);
      }
      this.layout();
    };
    e.client.solve(graph, { stuffed: e.stuffed, animate: this.settings.animate }, show, (pos) => {
      show(pos);
      this.setBusy(id, false);
    });
  }

  private setBusy(id: string, b: boolean) {
    const was = this.busy.size > 0;
    if (b) this.busy.add(id);
    else this.busy.delete(id);
    const is = this.busy.size > 0;
    if (was !== is) this.onBusy?.(is);
  }

  /** Places the pieces side by side on the floor, in panel order. */
  private layout() {
    const visible = this.order.map((id) => this.entries.get(id)!).filter((e) => e && e.ready && e.piece.group.visible);
    let x = 0;
    for (const e of visible) {
      const b = e.piece.bbox;
      e.piece.group.position.set(x - b.min.x, -b.min.y, -(b.min.z + b.max.z) / 2);
      x += b.max.x - b.min.x + GAP;
    }
    const total = Math.max(0, x - GAP);
    for (const e of visible) e.piece.group.position.x -= total / 2;

    const box = this.sceneBox();
    if (!box.isEmpty()) {
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      const r = Math.max(size.x, size.y, size.z) * 0.75 + 4;
      const cam = this.light.shadow.camera;
      cam.left = -r;
      cam.right = r;
      cam.top = r;
      cam.bottom = -r;
      cam.near = 0.5;
      cam.far = 200;
      cam.updateProjectionMatrix();
      this.light.target.position.copy(centre);
      this.light.position.set(centre.x + 12, 30, centre.z + 18);
      if (!this.userMoved) this.fit(box);
    }
    this.requestRender();
  }

  private sceneBox(): THREE.Box3 {
    const box = new THREE.Box3();
    for (const e of this.entries.values()) {
      if (!e.ready || !e.piece.group.visible) continue;
      const b = e.piece.bbox.clone().translate(e.piece.group.position);
      box.union(b);
    }
    return box;
  }

  private fit(box: THREE.Box3) {
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const fov = (this.camera.fov * Math.PI) / 180;
    const fitH = (size.y + 3) / (2 * Math.tan(fov / 2));
    const fitW = (Math.max(size.x, size.z) + 4) / (2 * Math.tan(fov / 2) * this.camera.aspect);
    const dist = Math.max(fitH, fitW, 8) * 1.15 + size.z / 2;
    this.controls.target.copy(centre);
    const dir = new THREE.Vector3(0, 0.38, 1).normalize();
    this.camera.position.copy(centre).addScaledVector(dir, dist);
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  resetView() {
    this.userMoved = false;
    const box = this.sceneBox();
    if (!box.isEmpty()) this.fit(box);
    else {
      this.controls.target.set(0, 5, 0);
      this.camera.position.set(0, 14, 34);
    }
    this.requestRender();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    for (const e of this.entries.values()) {
      e.client.dispose();
      e.piece.dispose();
    }
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }
}

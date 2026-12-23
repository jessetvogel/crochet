import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import type { Graph } from '../model/graph';
import { resolveColor } from '../pattern/colors';
import { applyLevel, buildLevel, refinePath, type SubdivisionLevel } from './subdivide';

/** Smoothing levels; big pieces get one level to stay fast. */
const subdivisions = (count: number) => (count < 1500 ? 2 : 1);
const GRID_OFFSET = 0.04;

/** One crocheted piece in the 3D view: smooth surface, stitch grid overlay and name label. */
export class PieceModel {
  readonly group = new THREE.Group();
  readonly bbox = new THREE.Box3();
  private mesh: THREE.Mesh;
  private grid: THREE.LineSegments;
  private label: CSS2DObject;
  private labelEl: HTMLDivElement;
  private material: THREE.MeshStandardMaterial;
  private gridMaterial: THREE.LineBasicMaterial;

  private graph: Graph | null = null;
  private levels: SubdivisionLevel[] = [];
  private gridPaths: number[][] = [];
  private gridIndex: Uint32Array = new Uint32Array();
  private smoothPos: Float32Array = new Float32Array();
  private baseColor = '#e8a0b4';
  private name = '';
  private stale = false;
  hasPositions = false;

  constructor() {
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.gridMaterial = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28 });
    this.grid = new THREE.LineSegments(new THREE.BufferGeometry(), this.gridMaterial);
    this.grid.visible = false;

    this.labelEl = document.createElement('div');
    this.labelEl.className = 'piece-label';
    this.label = new CSS2DObject(this.labelEl);
    this.group.add(this.mesh, this.grid, this.label);
  }

  /** New pattern topology. Positions follow via `setPositions`. */
  setGraph(graph: Graph) {
    this.graph = graph;
    this.levels = [];
    let tris = graph.triangles;
    let count = graph.count;
    for (let i = 0, n = subdivisions(graph.count); i < n && tris.length > 0; i++) {
      const level = buildLevel(count, tris);
      this.levels.push(level);
      tris = level.triangles;
      count = level.outCount;
    }

    // Grid lines follow the refined edges so they sit on the smooth surface.
    this.gridPaths = [];
    for (let e = 0; e < graph.gridEdges.length; e += 2) {
      let path = [graph.gridEdges[e], graph.gridEdges[e + 1]];
      for (const level of this.levels) path = refinePath(level, path);
      this.gridPaths.push(path);
    }
    const idx: number[] = [];
    for (const p of this.gridPaths) for (let i = 0; i + 1 < p.length; i++) idx.push(p[i], p[i + 1]);
    this.gridIndex = Uint32Array.from(idx);

    const geo = new THREE.BufferGeometry();
    geo.setIndex(new THREE.BufferAttribute(tris, 1));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.mesh.geometry.dispose();
    this.mesh.geometry = geo;

    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setIndex(new THREE.BufferAttribute(this.gridIndex, 1));
    gridGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.grid.geometry.dispose();
    this.grid.geometry = gridGeo;

    this.smoothPos = new Float32Array(count * 3);
    this.hasPositions = false;
    this.updateColors();
  }

  setPositions(pos: Float32Array) {
    if (!this.graph || pos.length !== this.graph.count * 3) return;
    let cur = pos;
    for (const level of this.levels) cur = applyLevel(level, cur, 3);
    this.smoothPos = cur;

    const geo = this.mesh.geometry;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    (attr.array as Float32Array).set(cur);
    attr.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    this.bbox.copy(geo.boundingBox!);
    this.hasPositions = true;
    this.updateGrid();
    this.updateLabelPosition();
  }

  private updateGrid() {
    const geo = this.grid.geometry;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!attr) return;
    const normals = this.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const out = attr.array as Float32Array;
    const p = this.smoothPos;
    const n = normals.array as Float32Array;
    for (let i = 0; i < out.length; i++) out[i] = p[i] + n[i] * GRID_OFFSET;
    attr.needsUpdate = true;
    geo.computeBoundingSphere();
  }

  private updateColors() {
    const g = this.graph;
    if (!g) return;
    const c = new THREE.Color();
    const cache = new Map<string, THREE.Color>();
    let cols = new Float32Array(g.count * 3);
    for (let i = 0; i < g.count; i++) {
      const k = g.colors[i];
      let col = cache.get(k);
      if (!col) {
        col = c.clone().setStyle(resolveColor(k, this.baseColor));
        cache.set(k, col);
      }
      cols[i * 3] = col.r;
      cols[i * 3 + 1] = col.g;
      cols[i * 3 + 2] = col.b;
    }
    // Edge midpoints take the average of their two ends.
    for (const level of this.levels) {
      const next = new Float32Array(level.outCount * 3);
      next.set(cols);
      for (let v = level.inCount; v < level.outCount; v++) {
        const k = level.rowStart[v];
        const a = level.cols[k] * 3;
        const b = level.cols[k + 1] * 3;
        for (let j = 0; j < 3; j++) next[v * 3 + j] = (cols[a + j] + cols[b + j]) / 2;
      }
      cols = next;
    }
    const attr = this.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    (attr.array as Float32Array).set(cols);
    attr.needsUpdate = true;
  }

  setBaseColor(color: string) {
    if (color === this.baseColor) return;
    this.baseColor = color;
    this.updateColors();
  }

  setName(name: string) {
    this.name = name;
    this.updateLabel();
  }

  setStale(stale: boolean) {
    this.stale = stale;
    this.material.transparent = stale;
    this.material.opacity = stale ? 0.45 : 1;
    this.material.depthWrite = !stale;
    this.material.needsUpdate = true;
    this.updateLabel();
  }

  setGridVisible(v: boolean) {
    this.grid.visible = v;
  }

  setVisible(v: boolean) {
    this.group.visible = v;
    this.labelEl.style.display = v ? '' : 'none';
  }

  private updateLabel() {
    this.labelEl.textContent = '';
    const name = document.createElement('span');
    name.textContent = this.name || 'Untitled';
    this.labelEl.append(name);
    if (this.stale) {
      const s = document.createElement('span');
      s.className = 'stale';
      s.textContent = 'out of date';
      this.labelEl.append(s);
    }
  }

  private updateLabelPosition() {
    const b = this.bbox;
    this.label.position.set((b.min.x + b.max.x) / 2, b.max.y + 1.2, (b.min.z + b.max.z) / 2);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.grid.geometry.dispose();
    this.material.dispose();
    this.gridMaterial.dispose();
    this.labelEl.remove();
    this.group.removeFromParent();
  }
}

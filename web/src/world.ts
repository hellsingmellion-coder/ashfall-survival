import * as THREE from 'three';
import { heightAt, rubbleNoise, slopeAt, generateScenery } from './shared/terrain.js';
import { DAY_LENGTH, START_TIME_OF_DAY, WATER_LEVEL, WORLD_SIZE } from './shared/config.js';

export type Quality = 'low' | 'medium' | 'high';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class World {
  scene: THREE.Scene;
  quality: Quality;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private stars: THREE.Points;
  private water: THREE.Mesh;
  private rain: THREE.Points | null = null;
  private rainData: Float32Array | null = null;
  private lightning = 0;
  private lightningTimer = 8;
  private nodeMeshes = new Map<string, THREE.InstancedMesh[]>();
  private nodeIndex = new Map<string, { meshes: THREE.InstancedMesh[]; index: number }>();
  private buildingMeshes = new Map<string, THREE.Object3D>();
  private flames: THREE.Mesh[] = [];
  private weatherKind = 'clear';
  onThunder?: () => void;

  constructor(scene: THREE.Scene, quality: Quality) {
    this.scene = scene;
    this.quality = quality;

    scene.fog = new THREE.FogExp2(0x6a746f, 0.0026);
    this.hemi = new THREE.HemisphereLight(0x93a8ac, 0x3a3a2e, 0.85);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffe6c4, 1.5);
    this.sun.position.set(80, 120, 60);
    scene.add(this.sun);
    scene.add(this.sun.target);
    this.applyShadowQuality(quality);

    this.buildTerrain();
    this.buildWater();
    this.buildScenery();
    this.buildSky();
    this.stars = this.buildStars();
    scene.add(this.stars);
  }

  private applyShadowQuality(q: Quality) {
    if (q === 'low') {
      this.sun.castShadow = false;
      return;
    }
    this.sun.castShadow = true;
    const size = q === 'high' ? 2048 : 1024;
    this.sun.shadow.mapSize.set(size, size);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 320;
    const d = q === 'high' ? 90 : 60;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0012;
    this.sun.shadow.normalBias = 0.05;
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.applyShadowQuality(q);
    this.rain?.geometry.setDrawRange(0, q === 'low' ? 700 : q === 'medium' ? 1600 : 2600);
  }

  private buildTerrain() {
    const seg = this.quality === 'low' ? 96 : this.quality === 'medium' ? 128 : 160;
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const sand = new THREE.Color(0x6d6350);
    const grass = new THREE.Color(0x44512f);
    const grass2 = new THREE.Color(0x56633a);
    const rock = new THREE.Color(0x59564e);
    const snow = new THREE.Color(0x9fa4a3);
    const mud = new THREE.Color(0x3c3a30);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = heightAt(x, z);
      pos.setY(i, h);
      const slope = slopeAt(x, z);
      const jitter = rubbleNoise(x * 0.35, z * 0.35);

      if (h < WATER_LEVEL + 1.4) tmp.copy(sand).lerp(mud, 0.45);
      else if (slope > 0.55) tmp.copy(rock);
      else if (h > 44) tmp.copy(snow);
      else tmp.copy(grass).lerp(grass2, jitter);
      if (h > 26 && h <= 44) tmp.lerp(rock, Math.min(1, (h - 26) / 22));
      tmp.offsetHSL(0, 0, (jitter - 0.5) * 0.06);

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    this.scene.add(mesh);
  }

  private buildWater() {
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshPhongMaterial({
      color: 0x2b4a54,
      transparent: true,
      opacity: 0.82,
      shininess: 120,
      specular: 0x8fb0c0,
      depthWrite: false,
    });
    this.water = new THREE.Mesh(geo, mat);
    this.water.position.y = WATER_LEVEL;
    this.water.receiveShadow = false;
    this.scene.add(this.water);
  }

  private buildScenery() {
    const scenery = generateScenery();
    const panelGeo = new THREE.BoxGeometry(1, 1, 1);
    const concrete = new THREE.MeshLambertMaterial({ color: 0x585650 });
    const rust = new THREE.MeshLambertMaterial({ color: 0x6b4a33 });
    const steel = new THREE.MeshLambertMaterial({ color: 0x50565a });

    const panels = new THREE.InstancedMesh(panelGeo, concrete, Math.max(1, scenery.length * 3 + 80));
    const metalParts = new THREE.InstancedMesh(panelGeo, rust, Math.max(1, scenery.length + 20));
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.2, 1, 6), steel, 24);
    const boulders = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), concrete, 40);
    panels.castShadow = true;
    panels.receiveShadow = true;
    metalParts.castShadow = true;
    poles.castShadow = true;
    boulders.castShadow = true;

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const p = new THREE.Vector3();
    let pi = 0;
    let mi = 0;
    let poi = 0;
    let bi = 0;

    for (const s of scenery) {
      const rot = s.rot || 0;
      if (s.kind === 'ruin') {
        // Three broken walls with different heights.
        const walls: [number, number, number, number][] = [
          [0, 2, s.w, s.h * 0.8],
          [s.w / 2, 0, 0.6, s.h],
          [0, -s.d / 2, s.w * 0.8, s.h * 0.45],
        ];
        for (const [ox, oz, w, h] of walls) {
          if (pi >= panels.count) break;
          p.set(s.x + ox * Math.cos(rot) - oz * Math.sin(rot), s.y + h / 2 - 0.4, s.z + ox * Math.sin(rot) + oz * Math.cos(rot));
          scale.set(Math.max(0.5, w), Math.max(0.6, h), 0.55);
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
          m.compose(p, q, scale);
          panels.setMatrixAt(pi++, m);
        }
      } else if (s.kind === 'container') {
        if (mi >= metalParts.count) continue;
        p.set(s.x, s.y + s.h / 2, s.z);
        scale.set(s.w, s.h, s.d * 0.6);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
        m.compose(p, q, scale);
        metalParts.setMatrixAt(mi++, m);
      } else if (s.kind === 'hangar') {
        if (pi >= panels.count) continue;
        p.set(s.x, s.y + s.h / 2, s.z);
        scale.set(s.w, s.h, s.d);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
        m.compose(p, q, scale);
        panels.setMatrixAt(pi++, m);
      } else if (s.kind === 'antenna') {
        if (poi >= poles.count) continue;
        p.set(s.x, s.y + s.h / 2, s.z);
        scale.set(1, s.h, 1);
        q.identity();
        m.compose(p, q, scale);
        poles.setMatrixAt(poi++, m);
      } else if (s.kind === 'boulder' || s.kind === 'cavemouth') {
        if (bi >= boulders.count) continue;
        const big = s.kind === 'cavemouth';
        p.set(s.x + (big ? 7 : 0), s.y + (big ? 3 : 1), s.z + (big ? -4 : 0));
        scale.set(big ? 7 : s.w * 0.6, big ? 9 : s.h * 0.7, big ? 6 : s.d * 0.6);
        q.setFromAxisAngle(new THREE.Vector3(0.2, 1, 0.1), rot);
        m.compose(p, q, scale);
        boulders.setMatrixAt(bi++, m);
      }
    }
    panels.count = pi;
    metalParts.count = mi;
    poles.count = poi;
    boulders.count = bi;
    this.scene.add(panels, metalParts, poles, boulders);
  }

  private buildSky() {
    const geo = new THREE.SphereGeometry(900, 24, 16);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x7b8f96) },
        bottom: { value: new THREE.Color(0xc7b89c) },
        sunPos: { value: new THREE.Vector3(0, 1, 0) },
        sunColor: { value: new THREE.Color(0xffd9a0) },
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 bottom; uniform vec3 sunPos; uniform vec3 sunColor;
        varying vec3 vWorld;
        void main() {
          vec3 dir = normalize(vWorld);
          float h = clamp(dir.y * 1.2, 0.0, 1.0);
          vec3 col = mix(bottom, top, pow(h, 0.72));
          float d = max(dot(dir, normalize(sunPos)), 0.0);
          col += sunColor * pow(d, 220.0) * 2.2;
          col += sunColor * pow(d, 6.0) * 0.14;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(geo, this.skyMat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  private buildStars() {
    const count = 900;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = Math.random();
      const v = Math.random() * 0.65 + 0.05;
      const theta = u * Math.PI * 2;
      const phi = Math.acos(v);
      const r = 780;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: 0xdfe6f0, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0 });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }

  // ------------------------------------------------------------- resources
  syncNodes(nodes: Iterable<any>) {
    const groups = new Map<string, any[]>();
    for (const n of nodes) {
      if (!groups.has(n.type)) groups.set(n.type, []);
      groups.get(n.type)!.push(n);
    }
    const barkMat = new THREE.MeshLambertMaterial({ color: 0x4a3624 });
    const leafMat = new THREE.MeshLambertMaterial({ color: 0x35452a, flatShading: true });
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x6a6a63, flatShading: true });
    const bushMat = new THREE.MeshLambertMaterial({ color: 0x3d5232, flatShading: true });
    const scrapMat = new THREE.MeshLambertMaterial({ color: 0x6a4a37, flatShading: true });
    const crateMat = new THREE.MeshLambertMaterial({ color: 0x7a5a34 });
    const crystalMat = new THREE.MeshStandardMaterial({ color: 0x54c7c0, emissive: 0x1f6b6b, emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.4 });

    const trunks = new THREE.CylinderGeometry(0.17, 0.28, 2.6, 6);
    trunks.translate(0, 1.3, 0);
    const canopy1 = new THREE.ConeGeometry(1.7, 3.2, 7);
    canopy1.translate(0, 3.4, 0);
    const canopy2 = new THREE.ConeGeometry(1.15, 2.2, 6);
    canopy2.translate(0, 5.0, 0);

    const specs: Record<string, { geo: THREE.BufferGeometry; mat: THREE.Material }[]> = {
      tree: [{ geo: trunks, mat: barkMat }, { geo: canopy1, mat: leafMat }, { geo: canopy2, mat: leafMat }],
      rock: [{ geo: new THREE.IcosahedronGeometry(0.95, 0), mat: rockMat }],
      bush: [{ geo: new THREE.SphereGeometry(0.8, 6, 5), mat: bushMat }],
      scrap: [{ geo: new THREE.BoxGeometry(1.3, 0.55, 1.7), mat: scrapMat }, { geo: new THREE.BoxGeometry(0.7, 0.3, 0.9), mat: scrapMat }],
      crate: [{ geo: new THREE.BoxGeometry(1.0, 0.8, 1.0), mat: crateMat }],
      crystal: [{ geo: new THREE.OctahedronGeometry(0.75, 0), mat: crystalMat }],
    };

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const axis = new THREE.Vector3(0, 1, 0);

    for (const [type, list] of groups) {
      const spec = specs[type];
      if (!spec) continue;
      const meshes = spec.map((s) => {
        const inst = new THREE.InstancedMesh(s.geo, s.mat, Math.max(1, list.length));
        inst.castShadow = type === 'tree' || type === 'rock' || type === 'crate';
        inst.receiveShadow = true;
        inst.count = list.length;
        this.scene.add(inst);
        return inst;
      });
      this.nodeMeshes.set(type, meshes);
      list.forEach((n, i) => {
        const y = heightAt(n.x, n.z);
        const r = 0.6 + ((n.x * 13.37 + n.z * 7.11) % 1 + 1) % 1 * 0.7;
        pos.set(n.x, y, n.z);
        scl.setScalar(type === 'bush' ? 0.9 : r);
        if (type === 'tree') scl.set(0.85 + r * 0.4, 0.8 + r * 0.5, 0.85 + r * 0.4);
        q.setFromAxisAngle(axis, ((n.x + n.z) % 6.28));
        m.compose(pos, q, scl);
        for (const mesh of meshes) mesh.setMatrixAt(i, m);
        this.nodeIndex.set(n.id, { meshes, index: i });
      });
      for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  setNodeCharges(id: string, charges: number) {
    const entry = this.nodeIndex.get(id);
    if (!entry) return;
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    entry.meshes[0].getMatrixAt(entry.index, m);
    m.decompose(pos, q, scl);
    if (charges <= 0) scl.setScalar(0.0001);
    m.compose(pos, q, scl);
    for (const mesh of entry.meshes) {
      mesh.setMatrixAt(entry.index, m);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------- buildings
  hasBuilding(id: string) {
    return this.buildingMeshes.has(id);
  }

  addBuilding(b: any) {
    if (this.buildingMeshes.has(b.id)) return;
    const y = heightAt(b.x, b.z);
    const group = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x6b4a2c });
    const stone = new THREE.MeshLambertMaterial({ color: 0x6a6a63, flatShading: true });
    const cloth = new THREE.MeshLambertMaterial({ color: 0x8a7f63 });

    if (b.type === 'campfire') {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), stone);
        st.position.set(Math.cos(a) * 0.75, 0.1, Math.sin(a) * 0.75);
        group.add(st);
      }
      for (let i = 0; i < 4; i++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.85, 5), wood);
        log.rotation.z = Math.PI / 2;
        log.rotation.y = (i / 4) * Math.PI;
        log.position.y = 0.22;
        group.add(log);
      }
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.85, 6), new THREE.MeshBasicMaterial({ color: 0xffa347 }));
      flame.position.y = 0.55;
      group.add(flame);
      this.flames.push(flame);
      const light = new THREE.PointLight(0xff9a4a, 2.4, 14, 2);
      light.position.y = 0.9;
      group.add(light);
    } else if (b.type === 'storage_box') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.65, 0.85), wood);
      body.position.y = 0.33;
      group.add(body);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.9), new THREE.MeshLambertMaterial({ color: 0x7d5836 }));
      lid.position.y = 0.7;
      group.add(lid);
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.64, 0.1), stone);
      band.position.set(0, 0.33, 0.39);
      group.add(band);
    } else if (b.type === 'wall') {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.2, 0.35), wood);
      wall.position.y = 1.1;
      group.add(wall);
      const top = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.16, 0.5), stone);
      top.position.y = 2.2;
      group.add(top);
    } else if (b.type === 'door') {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.1, 0.14), wood);
      frame.position.y = 1.05;
      group.add(frame);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), stone);
      knob.position.set(1.0, 1.05, 0.12);
      group.add(knob);
    } else if (b.type === 'shelter') {
      const floor = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.15, 5.2), wood);
      floor.position.y = 0.05;
      group.add(floor);
      const back = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.4, 0.2), wood);
      back.position.set(0, 1.2, -2.5);
      group.add(back);
      for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.4, 5.2), wood);
        wall.position.set(side * 2.5, 1.2, 0);
        group.add(wall);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.16, 5.6), cloth);
      roof.position.y = 2.5;
      roof.rotation.z = 0.06;
      group.add(roof);
      const light = new THREE.PointLight(0xffb070, 1.1, 9, 2);
      light.position.y = 1.9;
      group.add(light);
    } else if (b.type === 'bench') {
      const top = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 1.0), wood);
      top.position.y = 0.9;
      group.add(top);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.12), wood);
        leg.position.set(sx * 0.95, 0.45, sz * 0.4);
        group.add(leg);
      }
      const vice = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.3), stone);
      vice.position.set(0.7, 1.05, 0);
      group.add(vice);
    }

    group.position.set(b.x, y, b.z);
    group.rotation.y = b.rot || 0;
    group.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.userData.def = b;
    this.scene.add(group);
    this.buildingMeshes.set(b.id, group);
  }

  removeBuilding(id: string) {
    const mesh = this.buildingMeshes.get(id);
    if (!mesh) return;
    this.scene.remove(mesh);
    this.buildingMeshes.delete(id);
  }

  setDoorOpen(id: string, open: boolean) {
    const mesh = this.buildingMeshes.get(id);
    if (!mesh) return;
    mesh.rotation.y = (mesh.userData.def?.rot || 0) + (open ? Math.PI / 2 : 0);
  }

  // ------------------------------------------------------------ environment
  setWeather(kind: string) {
    this.weatherKind = kind;
    if (kind === 'clear') {
      if (this.rain) {
        this.scene.remove(this.rain);
        this.rain.geometry.dispose();
        this.rain = null;
        this.rainData = null;
      }
      return;
    }
    if (this.rain) return;
    const count = this.quality === 'low' ? 700 : this.quality === 'medium' ? 1600 : 2600;
    const data = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      data[i * 3] = (Math.random() - 0.5) * 70;
      data[i * 3 + 1] = Math.random() * 36;
      data[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data, 3));
    const mat = new THREE.PointsMaterial({ color: 0xa9c2cc, size: 0.14, transparent: true, opacity: 0.6, depthWrite: false });
    this.rain = new THREE.Points(geo, mat);
    this.rain.frustumCulled = false;
    this.rainData = data;
    this.scene.add(this.rain);
  }

  update(dt: number, worldTime: number, camera: THREE.Camera, weather: string) {
    if (weather !== this.weatherKind) this.setWeather(weather);

    const phase = (START_TIME_OF_DAY + worldTime / DAY_LENGTH) % 1;
    const angle = (phase - 0.25) * Math.PI * 2;
    const sunY = Math.sin(angle);
    const sunX = Math.cos(angle);
    const daylight = clamp(sunY * 1.9 + 0.3, 0, 1);
    const golden = Math.max(0, 1 - Math.abs(sunY) * 4);
    const rainy = weather === 'clear' ? 0 : weather === 'rain' ? 0.55 : 0.85;

    const camPos = camera.position;
    this.sun.position.set(camPos.x + sunX * 110, camPos.y + Math.max(18, sunY * 150), camPos.z + 55);
    this.sun.target.position.set(camPos.x, camPos.y, camPos.z);
    this.sun.target.updateMatrixWorld();

    const nightColor = new THREE.Color(0x24486e);
    const dayColor = new THREE.Color(0xffeed2);
    this.sun.color.copy(nightColor).lerp(dayColor, daylight);
    if (golden > 0.2) this.sun.color.lerp(new THREE.Color(0xffb070), golden * 0.45);
    this.sun.intensity = (0.16 + daylight * 1.45) + this.lightning * 2.6;

    this.hemi.intensity = 0.16 + daylight * 0.95 + this.lightning * 0.8;

    const topNight = new THREE.Color(0x05080f);
    const topDay = new THREE.Color(0x7b8f96);
    const botNight = new THREE.Color(0x141d24);
    const botDay = new THREE.Color(0xc7b89c);
    const top = topNight.clone().lerp(topDay, daylight);
    const bottom = botNight.clone().lerp(botDay, daylight);
    if (golden > 0.15) bottom.lerp(new THREE.Color(0xd08a4e), golden * 0.5);
    if (rainy > 0) {
      top.lerp(new THREE.Color(0x424b4f), rainy * 0.7);
      bottom.lerp(new THREE.Color(0x59605f), rainy * 0.7);
    }
    if (this.lightning > 0) {
      top.lerp(new THREE.Color(0xc9d7e0), this.lightning * 0.8);
      bottom.lerp(new THREE.Color(0xb9c9d4), this.lightning * 0.8);
    }
    this.skyMat.uniforms.top.value.copy(top);
    this.skyMat.uniforms.bottom.value.copy(bottom);
    this.skyMat.uniforms.sunPos.value.copy(this.sun.position).sub(camPos).normalize();
    this.skyMat.uniforms.sunColor.value.copy(this.sun.color);
    this.sky.position.copy(camPos);

    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(bottom);
    fog.density = 0.0022 + rainy * 0.0014 + (1 - daylight) * 0.0007;

    (this.stars.material as THREE.PointsMaterial).opacity = clamp((1 - daylight) * 1.2 - 0.15, 0, 1);
    this.stars.position.copy(camPos);

    if (this.water) {
      const mat = this.water.material as THREE.MeshPhongMaterial;
      mat.color.setHSL(0.53, 0.28, 0.14 + daylight * 0.12);
      this.water.position.x = camPos.x * 0;
    }

    // Campfire flicker
    for (const f of this.flames) {
      const s = 0.85 + Math.sin(performance.now() * 0.012 + f.id) * 0.12;
      f.scale.set(s, 0.9 + Math.random() * 0.2, s);
    }

    // Rain follows the camera
    if (this.rain && this.rainData) {
      const pos = this.rain.geometry.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const fall = (weather === 'storm' ? 34 : 22) * dt;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] -= fall;
        arr[i] += dt * 3.2;
        if (arr[i + 1] < 0) {
          arr[i + 1] = 34;
          arr[i] = (Math.random() - 0.5) * 70;
          arr[i + 2] = (Math.random() - 0.5) * 70;
        }
      }
      pos.needsUpdate = true;
      this.rain.position.set(camPos.x, 0, camPos.z);
    }

    // Lightning for storms
    this.lightning = Math.max(0, this.lightning - dt * 2.6);
    if (weather === 'storm') {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 6 + Math.random() * 14;
        this.lightning = 1;
        this.onThunder?.();
      }
    }
  }
}

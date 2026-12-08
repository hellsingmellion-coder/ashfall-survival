import * as THREE from 'three';

export interface Rig {
  root: THREE.Group;
  parts: any;
  weaponHolder: THREE.Group;
  offHolder: THREE.Group;
  weaponId: string | null;
  offId: string | null;
  walkPhase: number;
  light?: THREE.PointLight;
}

const mat = (color: string | number, opts: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, ...opts });

function capsule(r: number, len: number, material: THREE.Material) {
  return new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, 8), material);
}

/** Low-poly humanoid, 1.8 m tall, articulated at shoulders/elbows/hips/knees. */
export function createHumanoid(opts: { skin?: string; hair?: string; shirt?: string; pants?: string }): Rig {
  const skin = mat(opts.skin || '#c98d63');
  const shirt = mat(opts.shirt || '#4d5a3a');
  const pants = mat(opts.pants || '#33342b');
  const hairMat = mat(opts.hair || '#2b2118');
  const boot = mat('#2a2620');

  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.9;
  root.add(hips);

  hips.add(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.24), pants));

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.56, 0.27), shirt);
  torso.position.y = 0.36;
  hips.add(torso);

  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.3), mat('#5e6650'));
  chestPlate.position.set(0, 0.5, 0.01);
  hips.add(chestPlate);

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.34, 0.16), mat('#4a4232'));
  pack.position.set(0, 0.38, -0.2);
  hips.add(pack);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.1, 6), skin);
  neck.position.y = 0.68;
  hips.add(neck);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.26, 0.24), skin);
  head.position.y = 0.85;
  hips.add(head);

  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.09, 0.26), hairMat);
  hair.position.set(0, 0.975, 0.005);
  hips.add(hair);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), skin);
  nose.position.set(0, 0.85, 0.13);
  hips.add(nose);

  function makeArm(side: number) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.29, 0.56, 0);
    hips.add(shoulder);
    const upper = capsule(0.075, 0.24, shirt);
    upper.position.y = -0.16;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    shoulder.add(elbow);
    const fore = capsule(0.066, 0.22, skin);
    fore.position.y = -0.15;
    elbow.add(fore);
    const hand = new THREE.Group();
    hand.position.y = -0.29;
    elbow.add(hand);
    hand.add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, 0.07), skin));
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.06, 0.05), skin);
    thumb.position.set(-side * 0.05, 0.02, 0.03);
    hand.add(thumb);
    return { shoulder, elbow, hand };
  }

  function makeLeg(side: number) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.115, -0.06, 0);
    hips.add(hip);
    const thigh = capsule(0.095, 0.3, pants);
    thigh.position.y = -0.19;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.4;
    hip.add(knee);
    const shin = capsule(0.082, 0.28, pants);
    shin.position.y = -0.17;
    knee.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.24), boot);
    foot.position.set(0, -0.34, 0.04);
    knee.add(foot);
    return { hip, knee };
  }

  const armL = makeArm(-1);
  const armR = makeArm(1);
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  const weaponHolder = new THREE.Group();
  weaponHolder.rotation.x = Math.PI / 2;
  armR.hand.add(weaponHolder);

  const offHolder = new THREE.Group();
  offHolder.rotation.x = Math.PI / 2;
  armL.hand.add(offHolder);

  root.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  return { root, weaponHolder, offHolder, weaponId: null, offId: null, walkPhase: 0, parts: { hips, torso, head, armL, armR, legL, legR } };
}

/** Weapon and prop models, built along +Z with the grip at the origin. */
export function createWeaponModel(id: string | null): THREE.Group {
  const g = new THREE.Group();
  if (!id) return g;
  const wood = mat('#5b3f26');
  const steel = mat('#8a8f92', { metalness: 0.6, roughness: 0.45 });
  const dark = mat('#33383a', { metalness: 0.4, roughness: 0.6 });

  if (id === 'axe') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.82, 6), wood);
    handle.rotation.x = Math.PI / 2;
    handle.position.z = 0.34;
    g.add(handle);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.16), steel);
    blade.position.set(0, 0.09, 0.7);
    g.add(blade);
  } else if (id === 'pickaxe') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.82, 6), wood);
    handle.rotation.x = Math.PI / 2;
    handle.position.z = 0.34;
    g.add(handle);
    const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.5), steel);
    headMesh.position.set(0, 0.03, 0.72);
    g.add(headMesh);
  } else if (id === 'knife') {
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.04, 0.14), wood);
    handle.position.z = 0.1;
    g.add(handle);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.26), steel);
    blade.position.z = 0.3;
    g.add(blade);
  } else if (id === 'spear') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.8, 6), wood);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.72;
    g.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 6), steel);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 1.68;
    g.add(tip);
  } else if (id === 'bow') {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.022, 4, 12, Math.PI * 1.1), wood);
    arc.rotation.z = -Math.PI * 0.55;
    arc.rotation.x = Math.PI / 2;
    arc.position.z = 0.3;
    g.add(arc);
    const string = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.82, 0.008), mat('#ddd7c6'));
    string.position.set(0.02, 0, 0.3);
    g.add(string);
  } else if (id === 'rifle') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.13, 0.72), dark);
    body.position.z = 0.34;
    g.add(body);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.52, 6), steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = 0.92;
    g.add(barrel);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.26), wood);
    stock.position.z = -0.11;
    g.add(stock);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.1), dark);
    mag.position.set(0, -0.13, 0.34);
    g.add(mag);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 6), steel);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.09, 0.36);
    g.add(scope);
  } else if (id === 'torch') {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.55, 6), wood);
    stick.rotation.x = Math.PI / 2;
    stick.position.z = 0.28;
    g.add(stick);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 6), new THREE.MeshBasicMaterial({ color: 0xffb163 }));
    flame.rotation.x = -Math.PI / 2;
    flame.position.z = 0.62;
    g.add(flame);
  }

  g.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

/** Item carried in the left hand. */
export function setOffhand(rig: Rig, id: string | null) {
  if (rig.offId === id) return;
  rig.offId = id;
  rig.offHolder.clear();
  if (!id) return;
  rig.offHolder.add(createWeaponModel(id));
}

export function setWeapon(rig: Rig, id: string | null) {
  if (rig.weaponId === id) return;
  rig.weaponId = id;
  rig.weaponHolder.clear();
  rig.weaponHolder.add(createWeaponModel(id));
  if (id === 'torch') {
    const l = new THREE.PointLight(0xffa757, 1.4, 10, 2);
    l.position.set(0, 0.6, 0.6);
    rig.weaponHolder.add(l);
    rig.light = l;
  } else {
    rig.light = undefined;
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function updateRig(rig: Rig, anim: string, dt: number, speed = 0) {
  const p = rig.parts;
  const running = anim === 'run';
  const moving = running || anim === 'walk' || (speed > 0.3 && anim !== 'crouch' && anim !== 'gather' && anim !== 'build');
  if (moving) rig.walkPhase += dt * (running ? 9.2 : 6.2);
  else rig.walkPhase = lerp(rig.walkPhase % (Math.PI * 2), 0, Math.min(1, dt * 8));
  const s = Math.sin(rig.walkPhase);
  const c = Math.cos(rig.walkPhase);

  let hipY = 0.9, hipPitch = 0, lThigh = 0, rThigh = 0, lKnee = 0, rKnee = 0;
  let lArm = 0, rArm = 0, lElbow = -0.16, rElbow = -0.16, armSpread = 0.06, headPitch = 0;

  if (anim === 'crouch') {
    hipY = 0.62; hipPitch = 0.16;
    lThigh = 0.95; rThigh = 0.85; lKnee = -1.5; rKnee = -1.4;
    lArm = -0.35; rArm = -0.3; lElbow = -0.5; rElbow = -0.5;
  } else if (moving) {
    const amp = running ? 0.95 : 0.62;
    lThigh = s * amp; rThigh = -s * amp;
    lKnee = -Math.max(0, -s) * (running ? 1.25 : 0.8);
    rKnee = -Math.max(0, s) * (running ? 1.25 : 0.8);
    lArm = -s * (running ? 0.95 : 0.55);
    rArm = s * (running ? 0.95 : 0.55);
    lElbow = -0.35 - Math.abs(s) * 0.35;
    rElbow = -0.35 - Math.abs(c) * 0.35;
    hipY = 0.9 + Math.abs(s) * 0.04;
    headPitch = running ? 0.12 : 0.05;
    armSpread = 0.1;
  } else {
    hipY = 0.9 + Math.sin(performance.now() * 0.0016) * 0.008;
  }

  if (anim === 'gather') {
    rArm = -1.15 + Math.sin(performance.now() * 0.012) * 0.55;
    rElbow = -0.5; lArm = -0.35; hipPitch = 0.24; headPitch = 0.2;
  } else if (anim === 'build') {
    rArm = -1.5 + Math.sin(performance.now() * 0.016) * 0.7;
    rElbow = -0.4; hipPitch = 0.1;
  } else if (anim === 'attack') {
    rArm = -1.65; rElbow = -0.25; hipPitch = 0.08; lArm = -0.5;
  }

  if ((rig.weaponId === 'rifle' || rig.weaponId === 'bow') && anim !== 'attack') {
    rArm = lerp(rArm, -1.35, 0.6);
    rElbow = -0.2;
    lArm = lerp(lArm, -1.1, 0.6);
    lElbow = -0.7;
  }

  p.hips.position.y = hipY;
  p.hips.rotation.x = hipPitch;
  p.legL.hip.rotation.x = lThigh;
  p.legR.hip.rotation.x = rThigh;
  p.legL.knee.rotation.x = lKnee;
  p.legR.knee.rotation.x = rKnee;
  p.armL.shoulder.rotation.x = lArm;
  p.armR.shoulder.rotation.x = rArm;
  p.armL.shoulder.rotation.z = -armSpread;
  p.armR.shoulder.rotation.z = armSpread;
  p.armL.elbow.rotation.x = lElbow;
  p.armR.elbow.rotation.x = rElbow;
  p.head.rotation.x = headPitch * 0.5;
  p.torso.rotation.y = Math.sin(rig.walkPhase) * (moving ? 0.06 : 0.01);
}

/** Quadruped rig for wolves and bears. */
export function createQuadruped(kind: 'wolf' | 'bear'): Rig {
  const isBear = kind === 'bear';
  const fur = mat(isBear ? '#40301f' : '#575c60');
  const furDark = mat(isBear ? '#2c2115' : '#3f4448');
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(isBear ? 0.85 : 0.6, isBear ? 0.8 : 0.55, isBear ? 1.55 : 1.25), fur);
  body.position.y = isBear ? 1.0 : 0.78;
  root.add(body);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, isBear ? 0.35 : 0.28, isBear ? 0.85 : 0.68);
  body.add(headGroup);
  headGroup.add(new THREE.Mesh(new THREE.BoxGeometry(isBear ? 0.5 : 0.36, isBear ? 0.5 : 0.34, isBear ? 0.55 : 0.45), fur));
  const snout = new THREE.Mesh(new THREE.BoxGeometry(isBear ? 0.24 : 0.17, isBear ? 0.24 : 0.16, isBear ? 0.3 : 0.28), furDark);
  snout.position.set(0, -0.08, isBear ? 0.38 : 0.32);
  headGroup.add(snout);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(isBear ? 0.09 : 0.07, isBear ? 0.18 : 0.16, 4), furDark);
    ear.position.set(side * (isBear ? 0.17 : 0.13), isBear ? 0.3 : 0.22, 0);
    headGroup.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffca63 }));
    eye.position.set(side * 0.1, 0.06, isBear ? 0.28 : 0.23);
    headGroup.add(eye);
  }
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.09, isBear ? 0.25 : 0.5, 5), furDark);
  tail.position.set(0, isBear ? 0.1 : 0.05, isBear ? -0.8 : -0.68);
  tail.rotation.x = Math.PI / 2.2;
  body.add(tail);

  const legs: THREE.Group[] = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * (isBear ? 0.32 : 0.22), isBear ? -0.35 : -0.24, sz * (isBear ? 0.55 : 0.42));
    body.add(pivot);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(isBear ? 0.11 : 0.07, isBear ? 0.6 : 0.45, 2, 5), fur);
    leg.position.y = isBear ? -0.4 : -0.28;
    pivot.add(leg);
    legs.push(pivot);
  }

  root.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
  return {
    root, weaponHolder: new THREE.Group(), offHolder: new THREE.Group(),
    weaponId: null, offId: null, walkPhase: 0, parts: { body, headGroup, legs, tail },
  };
}

export function updateQuadruped(rig: Rig, dt: number, moving: boolean) {
  if (moving) rig.walkPhase += dt * 8;
  const s = Math.sin(rig.walkPhase);
  rig.parts.legs[0].rotation.x = s * 0.7;
  rig.parts.legs[1].rotation.x = -s * 0.7;
  rig.parts.legs[2].rotation.x = -s * 0.7;
  rig.parts.legs[3].rotation.x = s * 0.7;
  rig.parts.tail.rotation.z = Math.sin(rig.walkPhase * 0.6) * 0.2;
}

/** Simple humanoid enemy (infected / raider). */
export function createEnemyHumanoid(kind: 'zombie' | 'soldier'): Rig {
  const skin = mat(kind === 'zombie' ? '#7e8b62' : '#c39a78');
  const shirt = mat(kind === 'zombie' ? '#4a4a3c' : '#3a3f30');
  const pants = mat(kind === 'zombie' ? '#3a3b30' : '#2a2d26');
  const rig = createHumanoid({ skin: '#7e8b62', shirt: '#4a4a3c', pants: '#3a3b30', hair: '#2a2a22' });
  if (kind === 'soldier') {
    rig.parts.torso.material = shirt;
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat('#2f3a30'));
    helmet.position.set(0, 0.96, 0);
    rig.parts.hips.add(helmet);
    setWeapon(rig, 'rifle');
  } else {
    rig.parts.torso.material = skin;
  }
  return rig;
}
